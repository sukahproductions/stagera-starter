// Holds the signed-in session for this local server: starts a sign-in,
// finishes it on the loopback callback, refreshes before expiry, signs out.
// The tokens stay in this process and in the user's private state directory; nothing here
// returns them to a caller outside the server.
import type { IncomingMessage, ServerResponse } from "node:http";
import { TokenSession } from "./token-session";
import { forgetSecret, log, registerSecret } from "./log";
import { OAuthClient, OAuthError, type TokenSet } from "./oauth";
import { challengeFor, createState, createVerifier } from "./pkce";
import type { FileStore, StoredSession } from "./session-store";
import type { SessionManager } from "./modes";

/** A sign-in that has not come back within this time is dropped. */
export const PENDING_TTL_MS = 10 * 60_000;
const MAX_PENDING = 5;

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
  private session: TokenSession | null = null;
  private readonly pending = new Map<string, Pending>();
  private generation = 0;

  constructor(
    private readonly oauth: OAuthClient,
    private readonly store: FileStore,
    private readonly redirectUri: string,
    private readonly now: () => number,
  ) {
    const saved = store.readSession();
    if (saved) this.attach(saved);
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
  async startSignIn(_req: IncomingMessage, _res: ServerResponse): Promise<string> {
    const generation = this.generation;
    const clientId = await this.clientId();
    if (generation !== this.generation) throw new Error("Sign-in cancelled");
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

  async completeSignIn(_req: IncomingMessage, _res: ServerResponse, query: URLSearchParams): Promise<SignInResult> {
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
    const generation = this.generation;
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
    if (generation !== this.generation) return { ok: false, code: "state_mismatch" };
    const next = { clientId: entry.clientId, ...tokens };
    this.store.writeSession(next);
    this.attach(next);
    log("signed_in", { expires_in_s: Math.round((tokens.expiresAt - this.now()) / 1000) });
    return { ok: true };
  }

  private attach(tokens: StoredSession): void {
    this.close();
    this.remember(tokens);
    this.session = new TokenSession(tokens, this.oauth, this.now, () => this.signOut(), (previous, next) => {
      this.store.writeSession(next);
      this.forget(previous);
      this.remember(next);
    });
  }

  current(): TokenSession | null {
    return this.session;
  }

  /** Cancel in-flight work. A normal server shutdown preserves the disk session. */
  close(): void {
    this.generation += 1;
    this.pending.clear();
    if (this.session) this.forget(this.session.invalidate());
    this.session = null;
  }

  signOut(): void {
    this.close();
    this.store.clearSession();
    log("signed_out");
  }
}
