// Holds the signed-in session for this local server: starts a sign-in,
// finishes it on the loopback callback, refreshes before expiry, signs out.
// The tokens stay in this process and in .stagera/session.json; nothing here
// returns them to a caller outside the server.
import { forgetSecret, log, registerSecret } from "./log";
import { OAuthClient, OAuthError, type TokenSet } from "./oauth";
import { challengeFor, createState, createVerifier } from "./pkce";
import type { FileStore, StoredSession } from "./session-store";
import type { SessionManager } from "./modes";

/** Refresh when less than this much time is left on the access token. */
export const REFRESH_MARGIN_MS = 60_000;
/** A sign-in that has not come back within this time is dropped. */
export const PENDING_TTL_MS = 10 * 60_000;
const MAX_PENDING = 5;
/** After this many refreshes in a row that Stagera did not answer, the page offers Reconnect. */
export const RECONNECT_AFTER = 3;

/** Stagera did not answer a refresh (network error, timeout or 5xx). The session is kept. */
export class RefreshUnavailableError extends Error {
  constructor(readonly reconnect: boolean) {
    super("refresh_unavailable");
  }
}

/** Only these answers mean the sign-in is over: 400 invalid_grant, or 401. */
export function refreshIsFinal(err: unknown): boolean {
  return err instanceof OAuthError && ((err.status === 400 && err.code === "invalid_grant") || err.status === 401);
}

type Pending = { verifier: string; createdAt: number; clientId: string; redirectUri: string };

export type SignInResult = { ok: true } | { ok: false; code: SignInErrorCode };

export const SIGN_IN_ERROR_CODES = [
  "state_mismatch",
  "access_denied",
  "authorization_failed",
  "token_exchange_failed",
  "client_registration_failed",
] as const;
export type SignInErrorCode = (typeof SIGN_IN_ERROR_CODES)[number];

export class LocalSessionManager implements SessionManager {
  private session: StoredSession | null;
  private readonly pending = new Map<string, Pending>();
  private refreshing: Promise<StoredSession | null> | null = null;
  private refreshFailures = 0;

  constructor(
    private readonly oauth: OAuthClient,
    private readonly store: FileStore,
    private readonly redirectUri: string,
    private readonly now: () => number,
  ) {
    this.session = store.readSession();
    this.remember(this.session);
  }

  private remember(session: StoredSession | null): void {
    registerSecret(session?.accessToken);
    registerSecret(session?.refreshToken);
  }

  private forget(session: StoredSession | null): void {
    forgetSecret(session?.accessToken);
    forgetSecret(session?.refreshToken);
  }

  private async clientId(): Promise<string> {
    const stored = this.store.readClient();
    if (stored && stored.redirectUri === this.redirectUri) return stored.clientId;
    // Stagera binds a client to one exact callback, so a new port means a new client.
    const clientId = await this.oauth.registerClient(this.redirectUri);
    this.store.writeClient({ clientId, redirectUri: this.redirectUri });
    log("client_registered");
    return clientId;
  }

  private prunePending(): void {
    const now = this.now();
    for (const [state, entry] of this.pending) {
      if (now - entry.createdAt > PENDING_TTL_MS) this.pending.delete(state);
    }
    while (this.pending.size > MAX_PENDING) {
      const oldest = this.pending.keys().next().value;
      if (oldest === undefined) break;
      this.pending.delete(oldest);
    }
  }

  /** Returns the authorization URL to send the browser to. */
  async startSignIn(_req: import("node:http").IncomingMessage, _res: import("node:http").ServerResponse): Promise<string> {
    const clientId = await this.clientId();
    const state = createState();
    const verifier = createVerifier();
    this.pending.set(state, { verifier, createdAt: this.now(), clientId, redirectUri: this.redirectUri });
    this.prunePending();
    log("sign_in_started");
    return this.oauth.authorizationUrl({
      clientId,
      redirectUri: this.redirectUri,
      state,
      challenge: challengeFor(verifier),
    });
  }

  async completeSignIn(_req: import("node:http").IncomingMessage, _res: import("node:http").ServerResponse, query: URLSearchParams): Promise<SignInResult> {
    this.prunePending();
    const state = query.get("state") ?? "";
    const entry = state ? this.pending.get(state) : undefined;
    if (!entry) {
      log("sign_in_refused", { reason: "state_mismatch" });
      return { ok: false, code: "state_mismatch" };
    }
    // One use only, whatever happens next.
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
        { clientId: entry.clientId, redirectUri: entry.redirectUri, code, verifier: entry.verifier },
        this.now(),
      );
    } catch (err) {
      log("sign_in_refused", { reason: "token_exchange_failed", status: err instanceof OAuthError ? err.status : 0 });
      return { ok: false, code: "token_exchange_failed" };
    }
    this.save({ clientId: entry.clientId, ...tokens });
    log("signed_in", { expires_in_s: Math.round((tokens.expiresAt - this.now()) / 1000) });
    return { ok: true };
  }

  private save(session: StoredSession): void {
    this.forget(this.session);
    this.session = session;
    this.remember(session);
    this.store.writeSession(session);
  }

  signedIn(_req: import("node:http").IncomingMessage): boolean {
    return this.session !== null;
  }

  expiresAt(_req: import("node:http").IncomingMessage): number | null {
    return this.session?.expiresAt ?? null;
  }

  /** True after RECONNECT_AFTER refreshes in a row that Stagera did not answer. */
  reconnectSuggested(_req: import("node:http").IncomingMessage): boolean {
    return this.refreshFailures >= RECONNECT_AFTER;
  }

  signOut(_req?: import("node:http").IncomingMessage, _res?: import("node:http").ServerResponse): void {
    this.forget(this.session);
    this.session = null;
    this.refreshFailures = 0;
    this.store.clearSession();
    log("signed_out");
  }

  private async refresh(): Promise<StoredSession | null> {
    const current = this.session;
    if (!current?.refreshToken) {
      this.signOut();
      return null;
    }
    try {
      const tokens = await this.oauth.refresh(
        { clientId: current.clientId, refreshToken: current.refreshToken },
        this.now(),
      );
      const next: StoredSession = {
        clientId: current.clientId,
        ...tokens,
        // Keep the old refresh token only if the server did not send a new one.
        refreshToken: tokens.refreshToken ?? current.refreshToken,
      };
      this.save(next);
      this.refreshFailures = 0;
      log("token_refreshed");
      return next;
    } catch (err) {
      const status = err instanceof OAuthError ? err.status : 0;
      if (refreshIsFinal(err)) {
        log("refresh_refused", { status });
        this.signOut();
        return null;
      }
      // A network error, a timeout or a 5xx is not the end of the sign-in.
      // Keep the session; after a few in a row the page offers Reconnect.
      this.refreshFailures += 1;
      log("refresh_unavailable", { status, in_a_row: this.refreshFailures });
      throw new RefreshUnavailableError(this.refreshFailures >= RECONNECT_AFTER);
    }
  }

  /**
   * One refresh at a time; callers that arrive meanwhile wait for it.
   * Resolves null when signed out; rejects with RefreshUnavailableError when
   * Stagera did not answer.
   */
  async forceRefresh(_req: import("node:http").IncomingMessage, _res: import("node:http").ServerResponse): Promise<void> {
    if (!this.refreshing) {
      this.refreshing = this.refresh().finally(() => {
        this.refreshing = null;
      });
    }
    await this.refreshing;
  }

  /** A usable access token, refreshed first if it is close to expiry. */
  async accessToken(_req: import("node:http").IncomingMessage, _res: import("node:http").ServerResponse): Promise<string | null> {
    if (this.refreshing) return (await this.refreshing)?.accessToken ?? null;
    const session = this.session;
    if (!session) return null;
    if (session.expiresAt - this.now() > REFRESH_MARGIN_MS) return session.accessToken;
    await this.forceRefresh(_req, _res);
    return this.session?.accessToken ?? null;
  }
}
