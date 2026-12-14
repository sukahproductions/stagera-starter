// One instance per sign-in. Invalidate it before removing or replacing a user.
// Only this instance may persist a refresh, even when a previous request is
// still waiting for Stagera to reply.
import { log } from "./log";
import { OAuthClient, OAuthError, type TokenSet } from "./oauth";
import type { StoredSession } from "./session-store";

const REFRESH_MARGIN_MS = 60_000;
const RECONNECT_AFTER = 3;

export class RefreshUnavailableError extends Error {
  constructor(readonly reconnect: boolean) {
    super("refresh_unavailable");
  }
}

export class TokenSession {
  private refreshing: Promise<void> | null = null;
  private failures = 0;

  constructor(
    private tokens: StoredSession | null,
    private readonly oauth: OAuthClient,
    private readonly now: () => number,
    private readonly onRevoked: () => void,
    private readonly onRotate?: (previous: StoredSession, next: StoredSession) => void,
  ) {}

  get expiresAt(): number | null {
    return this.tokens?.expiresAt ?? null;
  }

  get reconnectSuggested(): boolean {
    return this.failures >= RECONNECT_AFTER;
  }

  invalidate(): StoredSession | null {
    const previous = this.tokens;
    this.tokens = null;
    return previous;
  }

  /** Concurrent reads share one refresh. A late 401 for the previous token
   * should use its replacement instead of rotating it a second time. */
  async accessToken(rejected?: string): Promise<string | null> {
    const current = this.tokens;
    if (!current) return null;
    if (!this.refreshing && (current.accessToken === rejected || current.expiresAt - this.now() <= REFRESH_MARGIN_MS)) {
      this.refreshing = this.refresh(current).finally(() => {
        this.refreshing = null;
      });
    }
    if (this.refreshing) await this.refreshing;
    return this.tokens?.accessToken ?? null;
  }

  private async refresh(current: StoredSession): Promise<void> {
    if (!current.refreshToken) {
      this.onRevoked();
      return;
    }
    let tokens: TokenSet;
    try {
      tokens = await this.oauth.refresh({ clientId: current.clientId, refreshToken: current.refreshToken }, this.now());
    } catch (err) {
      if (this.tokens !== current) return;
      const status = err instanceof OAuthError ? err.status : 0;
      if (err instanceof OAuthError && ((status === 400 && err.code === "invalid_grant") || status === 401)) {
        log("refresh_refused", { status });
        this.onRevoked();
        return;
      }
      this.failures += 1;
      log("refresh_unavailable", { status, in_a_row: this.failures });
      throw new RefreshUnavailableError(this.reconnectSuggested);
    }
    if (this.tokens !== current) return;
    const next = { ...tokens, clientId: current.clientId, refreshToken: tokens.refreshToken ?? current.refreshToken };
    this.onRotate?.(current, next);
    this.tokens = next;
    this.failures = 0;
    log("token_refreshed");
  }
}
