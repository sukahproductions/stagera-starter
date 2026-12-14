// This single-process implementation holds tokens and pending PKCE verifiers
// in memory. Only signed, opaque references travel in the browser's cookies.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { PENDING_TTL_MS, type SignInResult } from "../auth";
import type { StarterConfig } from "../config";
import { log } from "../log";
import type { SessionManager } from "../modes";
import { OAuthClient, OAuthError, type TokenSet } from "../oauth";
import { challengeFor, createState, createVerifier } from "../pkce";
import { TokenSession } from "../token-session";

const SESSION = "STAGERA_SESSION";
const STATE = "STAGERA_OAUTH_STATE";
export const IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000;
export const ABSOLUTE_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 10_000;
const MAX_PENDING = 10_000;
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;

type Entry = { session: TokenSession; createdAt: number; lastAccessed: number };
type Pending = { verifier: string; createdAt: number; previous: string | null; exchanging: boolean };

export class HostedSessionManager implements SessionManager {
  private readonly store = new Map<string, Entry>();
  private readonly pending = new Map<string, Pending>();
  private readonly secret: string;
  private readonly clientId: string;
  private readonly redirectUri: string;
  private readonly sweepTimer: NodeJS.Timeout;

  constructor(
    private readonly oauth: OAuthClient,
    config: StarterConfig,
    private readonly now: () => number,
    private readonly maxSessions = MAX_SESSIONS,
  ) {
    if (!config.sessionSecret || !config.clientId || !config.redirectUri) throw new Error("Missing hosted config");
    this.secret = config.sessionSecret;
    this.clientId = config.clientId;
    this.redirectUri = config.redirectUri;
    this.sweepTimer = setInterval(() => this.prune(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
  }

  private sign(name: string, id: string): string {
    const sig = createHmac("sha256", this.secret).update(name + ":" + id).digest("base64url");
    return id + "." + sig;
  }

  private readCookie(req: IncomingMessage, name: string): string | null {
    const prefix = name + "=";
    const pair = req.headers.cookie?.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
    if (!pair) return null;
    const raw = pair.slice(prefix.length);
    const id = raw.split(".")[0];
    if (!id) return null;
    const actual = Buffer.from(raw);
    const expected = Buffer.from(this.sign(name, id));
    return actual.length === expected.length && timingSafeEqual(actual, expected) ? id : null;
  }

  private cookie(res: ServerResponse, name: string, id: string | null): void {
    const value = id ? this.sign(name, id) : "";
    const attrs = [name + "=" + value, "HttpOnly", "SameSite=Lax", "Path=/"];
    if (this.redirectUri.startsWith("https://")) attrs.push("Secure");
    if (!id) attrs.push("Max-Age=0");
    else if (name === STATE) attrs.push("Max-Age=" + PENDING_TTL_MS / 1000);
    // Successful callbacks both expire the state cookie and set a session.
    res.appendHeader("Set-Cookie", attrs.join("; "));
  }

  private remove(id: string): void {
    this.store.get(id)?.session.invalidate();
    this.store.delete(id);
  }

  private expired(entry: Entry): boolean {
    const now = this.now();
    return now - entry.createdAt >= ABSOLUTE_TIMEOUT_MS || now - entry.lastAccessed >= IDLE_TIMEOUT_MS;
  }

  private sessionId(req: IncomingMessage): string | null {
    const id = this.readCookie(req, SESSION);
    if (!id) return null;
    const entry = this.store.get(id);
    if (!entry) return null;
    if (this.expired(entry)) {
      this.remove(id);
      return null;
    }
    // Keep the least recently used entry first for eviction at capacity.
    entry.lastAccessed = this.now();
    this.store.delete(id);
    this.store.set(id, entry);
    return id;
  }

  current(req: IncomingMessage): TokenSession | null {
    const id = this.sessionId(req);
    return id ? this.store.get(id)?.session ?? null : null;
  }

  private prunePending(): void {
    const now = this.now();
    for (const [state, entry] of this.pending) {
      if (now - entry.createdAt < PENDING_TTL_MS) break;
      this.pending.delete(state);
    }
  }

  private prune(): void {
    this.prunePending();
    for (const [id, entry] of this.store) if (this.expired(entry)) this.remove(id);
  }

  async startSignIn(req: IncomingMessage, res: ServerResponse): Promise<string> {
    this.prunePending();
    const prior = this.readCookie(req, STATE);
    if (prior) this.pending.delete(prior);
    if (this.pending.size >= MAX_PENDING) {
      const oldest = this.pending.keys().next().value;
      if (oldest) this.pending.delete(oldest);
    }
    const state = createState();
    const verifier = createVerifier();
    this.pending.set(state, { verifier, createdAt: this.now(), previous: this.sessionId(req), exchanging: false });
    this.cookie(res, STATE, state);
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
    const state = this.readCookie(req, STATE);
    const mismatch = { ok: false, code: "state_mismatch" } as const;
    if (!state || query.get("state") !== state) return mismatch;
    const entry = this.pending.get(state);
    if (!entry || entry.exchanging) return mismatch;
    entry.exchanging = true;
    this.cookie(res, STATE, null);

    // Keep a consumed entry during exchange so a concurrent logout can cancel it.
    let tokens: TokenSet;
    try {
      const error = query.get("error");
      if (error) return { ok: false, code: error === "access_denied" ? "access_denied" : "authorization_failed" };
      const code = query.get("code");
      if (!code) return { ok: false, code: "authorization_failed" };
      tokens = await this.oauth.exchangeCode(
        { clientId: this.clientId, redirectUri: this.redirectUri, code, verifier: entry.verifier },
        this.now(),
      );
      if (this.pending.get(state) !== entry || this.now() - entry.createdAt >= PENDING_TTL_MS) return mismatch;
      if (this.sessionId(req) !== entry.previous) return mismatch;
    } catch (err) {
      log("sign_in_refused", { reason: "token_exchange_failed", status: err instanceof OAuthError ? err.status : 0 });
      return { ok: false, code: "token_exchange_failed" };
    } finally {
      this.pending.delete(state);
    }

    if (entry.previous) this.remove(entry.previous);
    if (this.store.size >= this.maxSessions) {
      const oldest = this.store.keys().next().value;
      if (oldest) this.remove(oldest);
    }
    const id = randomBytes(16).toString("hex");
    const now = this.now();
    const session = new TokenSession({ clientId: this.clientId, ...tokens }, this.oauth, this.now, () => this.remove(id));
    this.store.set(id, { session, createdAt: now, lastAccessed: now });
    this.cookie(res, SESSION, id);
    log("signed_in");
    return { ok: true };
  }

  signOut(req: IncomingMessage, res: ServerResponse): void {
    const state = this.readCookie(req, STATE);
    if (state) this.pending.delete(state);
    const id = this.readCookie(req, SESSION);
    if (id) this.remove(id);
    this.cookie(res, STATE, null);
    this.cookie(res, SESSION, null);
    log("signed_out");
  }

  close(): void {
    clearInterval(this.sweepTimer);
    this.pending.clear();
    for (const id of this.store.keys()) this.remove(id);
  }
}
