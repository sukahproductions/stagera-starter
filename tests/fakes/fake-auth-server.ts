// A fake OAuth 2.1 authorization server for tests. It behaves like the parts of
// Stagera's authorization server (Supabase Auth OAuth server) that the starter
// uses: dynamic client registration for a public loopback client, the
// authorization code flow with PKCE S256 only, and refresh token rotation.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export type FakeAuthOptions = {
  expiresIn?: number;
  /** Refresh answers 400 invalid_grant. */
  refreshFails?: boolean;
  /** Refresh answers this status (for example 500) with a server error body. */
  refreshStatus?: number;
  /** Refresh closes the connection without answering (a network error). */
  refreshDrop?: boolean;
};

type Client = { clientId: string; redirectUris: string[]; clientName: string };
type CodeGrant = {
  clientId: string;
  redirectUri: string;
  challenge: string;
  scope: string;
  used: boolean;
};

export type FakeAuthServer = {
  url: string;
  issuer: string;
  endpoints: {
    authorizationEndpoint: string;
    tokenEndpoint: string;
    registrationEndpoint: string;
  };
  clients: Map<string, Client>;
  authorizeRequests: URLSearchParams[];
  tokenRequests: URLSearchParams[];
  registrations: number;
  options: FakeAuthOptions;
  isValidAccessToken: (token: string) => boolean;
  issuedSecrets: () => string[];
  expireAllAccessTokens: () => void;
  close: () => Promise<void>;
};

const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+\/[^?#]*$/;

function base64url(buffer: Buffer): string {
  return buffer.toString("base64url");
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString("utf8");
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

export async function startFakeAuthServer(options: FakeAuthOptions = {}): Promise<FakeAuthServer> {
  const clients = new Map<string, Client>();
  const codes = new Map<string, CodeGrant>();
  const accessTokens = new Map<string, number>();
  const refreshTokens = new Map<string, { clientId: string; scope: string }>();
  const secrets: string[] = [];
  const authorizeRequests: URLSearchParams[] = [];
  const tokenRequests: URLSearchParams[] = [];
  const state = { registrations: 0 };

  const issueTokens = (clientId: string, scope: string) => {
    const accessToken = `fake-access-${base64url(randomBytes(24))}`;
    const refreshToken = `fake-refresh-${base64url(randomBytes(24))}`;
    const expiresIn = server.options.expiresIn ?? 3600;
    accessTokens.set(accessToken, Date.now() + expiresIn * 1000);
    refreshTokens.set(refreshToken, { clientId, scope });
    secrets.push(accessToken, refreshToken);
    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: "bearer",
      expires_in: expiresIn,
      scope,
    };
  };

  const httpServer: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://fake-auth");
      if (req.method === "POST" && url.pathname === "/auth/v1/oauth/clients/register") {
        const body = JSON.parse(await readBody(req)) as Record<string, unknown>;
        const redirectUris = body.redirect_uris;
        if (
          body.token_endpoint_auth_method !== "none" ||
          !Array.isArray(redirectUris) ||
          redirectUris.length === 0 ||
          !redirectUris.every((uri) => typeof uri === "string" && LOOPBACK.test(uri))
        ) {
          json(res, 400, { error: "invalid_client_metadata" });
          return;
        }
        const clientId = randomUUID();
        state.registrations += 1;
        clients.set(clientId, {
          clientId,
          redirectUris: redirectUris as string[],
          clientName: String(body.client_name ?? ""),
        });
        json(res, 201, {
          client_id: clientId,
          client_type: "public",
          token_endpoint_auth_method: "none",
          redirect_uris: redirectUris,
          client_name: body.client_name,
        });
        return;
      }
      if (req.method === "GET" && url.pathname === "/auth/v1/oauth/authorize") {
        authorizeRequests.push(url.searchParams);
        const p = url.searchParams;
        const client = clients.get(p.get("client_id") ?? "");
        const redirectUri = p.get("redirect_uri") ?? "";
        if (!client || !client.redirectUris.includes(redirectUri)) {
          json(res, 400, { error: "invalid_client" });
          return;
        }
        if (
          p.get("response_type") !== "code" ||
          p.get("code_challenge_method") !== "S256" ||
          !p.get("code_challenge") ||
          !(p.get("scope") ?? "").split(" ").includes("openid")
        ) {
          json(res, 400, { error: "invalid_request" });
          return;
        }
        const code = base64url(randomBytes(16));
        codes.set(code, {
          clientId: client.clientId,
          redirectUri,
          challenge: p.get("code_challenge") ?? "",
          scope: p.get("scope") ?? "",
          used: false,
        });
        const target = new URL(redirectUri);
        target.searchParams.set("code", code);
        target.searchParams.set("state", p.get("state") ?? "");
        res.writeHead(302, { Location: target.toString() });
        res.end();
        return;
      }
      if (req.method === "POST" && url.pathname === "/auth/v1/oauth/token") {
        const form = new URLSearchParams(await readBody(req));
        tokenRequests.push(form);
        const grantType = form.get("grant_type");
        if (grantType === "authorization_code") {
          const grant = codes.get(form.get("code") ?? "");
          const verifier = form.get("code_verifier") ?? "";
          const challenge = base64url(createHash("sha256").update(verifier).digest());
          if (
            !grant ||
            grant.used ||
            grant.clientId !== form.get("client_id") ||
            grant.redirectUri !== form.get("redirect_uri") ||
            grant.challenge !== challenge
          ) {
            json(res, 400, { error: "invalid_grant" });
            return;
          }
          grant.used = true;
          json(res, 200, issueTokens(grant.clientId, grant.scope));
          return;
        }
        if (grantType === "refresh_token") {
          if (server.options.refreshDrop) {
            req.socket.destroy();
            return;
          }
          if (server.options.refreshStatus) {
            json(res, server.options.refreshStatus, { error: "server_error" });
            return;
          }
          const presented = form.get("refresh_token") ?? "";
          const record = refreshTokens.get(presented);
          if (server.options.refreshFails || !record || record.clientId !== form.get("client_id")) {
            json(res, 400, { error: "invalid_grant" });
            return;
          }
          refreshTokens.delete(presented);
          json(res, 200, issueTokens(record.clientId, record.scope));
          return;
        }
        json(res, 400, { error: "unsupported_grant_type" });
        return;
      }
      json(res, 404, { error: "not_found" });
    })().catch(() => {
      json(res, 500, { error: "fake_failure" });
    });
  });

  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const port = (httpServer.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}`;
  const issuer = `${url}/auth/v1`;

  const server: FakeAuthServer = {
    url,
    issuer,
    endpoints: {
      authorizationEndpoint: `${issuer}/oauth/authorize`,
      tokenEndpoint: `${issuer}/oauth/token`,
      registrationEndpoint: `${issuer}/oauth/clients/register`,
    },
    clients,
    authorizeRequests,
    tokenRequests,
    get registrations() {
      return state.registrations;
    },
    options,
    isValidAccessToken: (token) => (accessTokens.get(token) ?? 0) > Date.now(),
    issuedSecrets: () => [...secrets],
    expireAllAccessTokens: () => {
      for (const key of accessTokens.keys()) accessTokens.set(key, 0);
    },
    close: () =>
      new Promise<void>((resolve) => {
        httpServer.closeAllConnections();
        httpServer.close(() => resolve());
      }),
  };
  return server;
}
