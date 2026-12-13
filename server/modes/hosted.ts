import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { log } from "../log";
import { OAuthClient, OAuthError, type TokenSet } from "../oauth";
import { challengeFor, createState, createVerifier } from "../pkce";
import type { StoredSession } from "../session-store";
import type { SessionManager } from "../modes";
import type { StarterConfig } from "../config";
import { RefreshUnavailableError, refreshIsFinal, type SignInResult, type SignInErrorCode } from "../auth";

const HOSTED_COOKIE = "STAGERA_SESSION";
const HOSTED_STATE_COOKIE = "STAGERA_OAUTH_STATE";

export const PENDING_TTL_MS = 10 * 60_000;
export const REFRESH_MARGIN_MS = 60_000;
export const RECONNECT_AFTER = 3;

export const IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000;
export const ABSOLUTE_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_SESSIONS = 10000;
export const SWEEP_INTERVAL_MS = 60 * 60 * 1000;

function sign(id: string, secret: string): string {
  const sig = createHmac("sha256", secret).update(id).digest("base64url");
  return `${id}.${sig}`;
}

function verify(cookie: string, secret: string): string | null {
  const parts = cookie.split(".");
  if (parts.length !== 2) return null;
  const id = parts[0];
  if (!id) return null;
  const expected = sign(id, secret);
  if (expected.length !== cookie.length) return null;
  if (!timingSafeEqual(Buffer.from(cookie), Buffer.from(expected))) return null;
  return id;
}

function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie ?? "";
  const result: Record<string, string> = {};
  for (const part of header.split(";")) {
    const split = part.trim().split("=");
    const key = split[0];
    if (key) result[key] = split.slice(1).join("=");
  }
  return result;
}

interface SessionData {
  session: StoredSession;
  refreshFailures: number;
  createdAt: number;
  lastAccessed: number;
}

export class HostedSessionManager implements SessionManager {
  private readonly store = new Map<string, SessionData>();
  private readonly pending = new Map<string, { verifier: string; createdAt: number }>();
  private readonly secret: string;
  private readonly clientId: string;
  private readonly redirectUri: string;
  private refreshing = new Map<string, Promise<StoredSession | null>>();
  private readonly sweepTimer: NodeJS.Timeout;

  constructor(
    private readonly oauth: OAuthClient,
    private readonly config: StarterConfig,
    private readonly now: () => number,
  ) {
    if (!config.sessionSecret || !config.clientId || !config.redirectUri) {
      throw new Error("Missing hosted config");
    }
    this.secret = config.sessionSecret;
    this.clientId = config.clientId;
    this.redirectUri = config.redirectUri;
    
    this.sweepTimer = setInterval(() => this.prune(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
  }

  private getSessionId(req: IncomingMessage): string | null {
    const cookies = parseCookies(req);
    const value = cookies[HOSTED_COOKIE];
    if (!value) return null;
    const id = verify(value, this.secret);
    if (!id) return null;
    
    const data = this.store.get(id);
    if (!data) return null;
    
    const n = this.now();
    if (n - data.createdAt > ABSOLUTE_TIMEOUT_MS || n - data.lastAccessed > IDLE_TIMEOUT_MS) {
      this.store.delete(id);
      return null;
    }
    
    data.lastAccessed = n;
    return id;
  }

  private setSessionCookie(res: ServerResponse, id: string): void {
    const value = sign(id, this.secret);
    const secure = this.config.redirectUri?.startsWith("https://") ? "Secure;" : "";
    res.setHeader("Set-Cookie", `${HOSTED_COOKIE}=${value}; HttpOnly; ${secure} SameSite=Lax; Path=/`);
  }

  private clearSessionCookie(res: ServerResponse): void {
    const secure = this.config.redirectUri?.startsWith("https://") ? "Secure;" : "";
    res.setHeader("Set-Cookie", `${HOSTED_COOKIE}=; HttpOnly; ${secure} SameSite=Lax; Path=/; Max-Age=0`);
  }

  private setStateCookie(res: ServerResponse, state: string): void {
    const value = sign(state, this.secret);
    const secure = this.config.redirectUri?.startsWith("https://") ? "Secure;" : "";
    res.setHeader("Set-Cookie", `${HOSTED_STATE_COOKIE}=${value}; HttpOnly; ${secure} SameSite=Lax; Path=/; Max-Age=600`);
  }

  private clearStateCookie(res: ServerResponse): void {
    const secure = this.config.redirectUri?.startsWith("https://") ? "Secure;" : "";
    res.setHeader("Set-Cookie", `${HOSTED_STATE_COOKIE}=; HttpOnly; ${secure} SameSite=Lax; Path=/; Max-Age=0`);
  }

  private prunePending(): void {
    const now = this.now();
    for (const [state, entry] of this.pending) {
      if (now - entry.createdAt > PENDING_TTL_MS) this.pending.delete(state);
    }
  }

  prune(): void {
    this.prunePending();
    const now = this.now();
    for (const [id, data] of this.store) {
      if (now - data.createdAt > ABSOLUTE_TIMEOUT_MS || now - data.lastAccessed > IDLE_TIMEOUT_MS) {
        this.store.delete(id);
      }
    }
  }

  private enforceMaxSize(): void {
    if (this.store.size >= MAX_SESSIONS) {
      let oldestId: string | null = null;
      let oldestTime = Infinity;
      for (const [id, data] of this.store) {
        if (data.lastAccessed < oldestTime) {
          oldestTime = data.lastAccessed;
          oldestId = id;
        }
      }
      if (oldestId) this.store.delete(oldestId);
    }
  }

  async startSignIn(_req: IncomingMessage, res: ServerResponse): Promise<string> {
    const state = createState();
    const verifier = createVerifier();
    this.pending.set(state, { verifier, createdAt: this.now() });
    this.setStateCookie(res, state);
    this.prunePending();
    log("sign_in_started");
    return this.oauth.authorizationUrl({
      clientId: this.clientId,
      redirectUri: this.redirectUri,
      state,
      challenge: challengeFor(verifier),
    });
  }

  async completeSignIn(req: IncomingMessage, res: ServerResponse, query: URLSearchParams): Promise<SignInResult> {
    this.prunePending();
    
    const cookies = parseCookies(req);
    const stateCookie = cookies[HOSTED_STATE_COOKIE];
    let expectedState: string | null = null;
    if (stateCookie) {
      expectedState = verify(stateCookie, this.secret);
    }
    
    // Clear state cookie regardless of outcome to prevent reuse
    if (stateCookie) {
      this.clearStateCookie(res);
    }

    const state = query.get("state") ?? "";
    
    if (!expectedState || state !== expectedState) {
      log("sign_in_refused", { reason: "state_mismatch" });
      return { ok: false, code: "state_mismatch" };
    }

    const entry = state ? this.pending.get(state) : undefined;
    if (!entry) {
      log("sign_in_refused", { reason: "state_mismatch" }); // Pending expired or invalid
      return { ok: false, code: "state_mismatch" };
    }
    
    // Consume the pending entry once
    this.pending.delete(state);
    
    const error = query.get("error");
    if (error) {
      const code: SignInErrorCode = error === "access_denied" ? "access_denied" : "authorization_failed";
      log("sign_in_refused", { reason: code });
      return { ok: false, code };
    }
    const code = query.get("code");
    if (!code) return { ok: false, code: "authorization_failed" };
    
    let tokens: TokenSet;
    try {
      tokens = await this.oauth.exchangeCode(
        { clientId: this.clientId, redirectUri: this.redirectUri, code, verifier: entry.verifier },
        this.now(),
      );
    } catch (err) {
      log("sign_in_refused", { reason: "token_exchange_failed", status: err instanceof OAuthError ? err.status : 0 });
      return { ok: false, code: "token_exchange_failed" };
    }
    
    this.prune();
    this.enforceMaxSize();
    
    const id = randomBytes(16).toString("hex");
    const now = this.now();
    this.store.set(id, {
      session: { clientId: this.clientId, ...tokens },
      refreshFailures: 0,
      createdAt: now,
      lastAccessed: now
    });
    this.setSessionCookie(res, id);
    log("signed_in", { expires_in_s: Math.round((tokens.expiresAt - this.now()) / 1000) });
    return { ok: true };
  }

  signedIn(req: IncomingMessage): boolean {
    const id = this.getSessionId(req);
    return id !== null && this.store.has(id);
  }

  expiresAt(req: IncomingMessage): number | null {
    const id = this.getSessionId(req);
    if (!id) return null;
    const data = this.store.get(id);
    return data?.session.expiresAt ?? null;
  }

  reconnectSuggested(req: IncomingMessage): boolean {
    const id = this.getSessionId(req);
    if (!id) return false;
    const data = this.store.get(id);
    return (data?.refreshFailures ?? 0) >= RECONNECT_AFTER;
  }

  signOut(req: IncomingMessage, res: ServerResponse): void {
    const id = this.getSessionId(req);
    if (id) this.store.delete(id);
    this.clearSessionCookie(res);
    log("signed_out");
  }

  private async refresh(id: string): Promise<StoredSession | null> {
    const data = this.store.get(id);
    if (!data?.session.refreshToken) {
      this.store.delete(id);
      return null;
    }
    const current = data.session;
    try {
      const tokens = await this.oauth.refresh(
        { clientId: current.clientId, refreshToken: current.refreshToken! },
        this.now(),
      );
      const next: StoredSession = {
        clientId: current.clientId,
        ...tokens,
        refreshToken: tokens.refreshToken ?? current.refreshToken,
      };
      this.store.set(id, { session: next, refreshFailures: 0, createdAt: data.createdAt, lastAccessed: this.now() });
      log("token_refreshed");
      return next;
    } catch (err) {
      const status = err instanceof OAuthError ? err.status : 0;
      if (refreshIsFinal(err)) {
        log("refresh_refused", { status });
        this.store.delete(id);
        return null;
      }
      data.refreshFailures += 1;
      log("refresh_unavailable", { status, in_a_row: data.refreshFailures });
      throw new RefreshUnavailableError(data.refreshFailures >= RECONNECT_AFTER);
    }
  }

  async forceRefresh(req: IncomingMessage, _res: ServerResponse): Promise<void> {
    const id = this.getSessionId(req);
    if (!id) return;
    if (!this.refreshing.has(id)) {
      const p = this.refresh(id).finally(() => this.refreshing.delete(id));
      this.refreshing.set(id, p);
    }
    await this.refreshing.get(id);
  }

  async accessToken(req: IncomingMessage, _res: ServerResponse): Promise<string | null> {
    const id = this.getSessionId(req);
    if (!id) return null;
    if (this.refreshing.has(id)) return (await this.refreshing.get(id))?.accessToken ?? null;
    const data = this.store.get(id);
    if (!data) return null;
    const session = data.session;
    if (session.expiresAt - this.now() > REFRESH_MARGIN_MS) return session.accessToken;
    await this.forceRefresh(req, _res);
    return this.store.get(id)?.session.accessToken ?? null;
  }
}
