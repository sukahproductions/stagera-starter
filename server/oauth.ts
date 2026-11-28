// The OAuth 2.1 calls the starter makes to Stagera's authorization server:
// register a public loopback client (RFC 7591), build the authorization URL
// (code flow, PKCE S256, RFC 8707 resource), exchange the code, and refresh.
// No client secret exists: the client is public and PKCE binds the code.
import type { StarterConfig } from "./config";

export type TokenSet = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  scope: string;
};

export class OAuthError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

type FetchLike = typeof fetch;

const TIMEOUT_MS = 15_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await response.json();
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
}

export class OAuthClient {
  constructor(
    private readonly config: StarterConfig,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  async registerClient(redirectUri: string): Promise<string> {
    const response = await this.fetchImpl(this.config.authServer.registrationEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_name: this.config.clientName,
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        scope: this.config.scopes.join(" "),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await readJson(response);
    if (!response.ok || typeof body.client_id !== "string" || body.client_id.length === 0) {
      throw new OAuthError("client_registration_failed", response.status);
    }
    return body.client_id;
  }

  authorizationUrl(input: { clientId: string; redirectUri: string; state: string; challenge: string }): string {
    const url = new URL(this.config.authServer.authorizationEndpoint);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", input.clientId);
    url.searchParams.set("redirect_uri", input.redirectUri);
    url.searchParams.set("scope", this.config.scopes.join(" "));
    url.searchParams.set("state", input.state);
    url.searchParams.set("code_challenge", input.challenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("resource", this.config.resource);
    return url.toString();
  }

  private async tokenRequest(form: URLSearchParams, now: number): Promise<TokenSet> {
    form.set("resource", this.config.resource);
    const response = await this.fetchImpl(this.config.authServer.tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: form.toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await readJson(response);
    const accessToken = body.access_token;
    const expiresIn = body.expires_in;
    if (!response.ok || typeof accessToken !== "string" || accessToken.length === 0) {
      throw new OAuthError(typeof body.error === "string" ? body.error : "token_request_failed", response.status);
    }
    if (typeof body.token_type === "string" && body.token_type.toLowerCase() !== "bearer") {
      throw new OAuthError("unsupported_token_type", response.status);
    }
    const seconds = typeof expiresIn === "number" && expiresIn > 0 ? expiresIn : 3600;
    return {
      accessToken,
      refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : null,
      expiresAt: now + seconds * 1000,
      scope: typeof body.scope === "string" ? body.scope : this.config.scopes.join(" "),
    };
  }

  exchangeCode(input: { clientId: string; redirectUri: string; code: string; verifier: string }, now: number): Promise<TokenSet> {
    return this.tokenRequest(
      new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        redirect_uri: input.redirectUri,
        client_id: input.clientId,
        code_verifier: input.verifier,
      }),
      now,
    );
  }

  refresh(input: { clientId: string; refreshToken: string }, now: number): Promise<TokenSet> {
    return this.tokenRequest(
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: input.refreshToken,
        client_id: input.clientId,
      }),
      now,
    );
  }
}
