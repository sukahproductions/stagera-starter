// Upstream hosts stay fixed. The environment only configures how the starter
// is reached and which registered client to use in hosted mode.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stateDirFor } from "./state-dir";

export type AuthServerEndpoints = {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string;
};

export type StarterConfig = {
  /** Port to listen on. 0 picks a free port (tests only). */
  port: number;
  /** Stagera Public API v2 base, with no trailing slash. */
  apiBase: string;
  authServer: AuthServerEndpoints;
  /** The protected resource the token is for (the Stagera MCP audience). */
  resource: string;
  scopes: readonly string[];
  /** Shown to the admin on Stagera's consent page as "Local app". */
  clientName: string;
  /** Folder that holds session.json and client.json, outside the repo (server/state-dir.ts). */
  stateDir: string;
  /** The committed list of actions this app may run (stagera.actions.json). */
  actionsAllowlistPath: string;
  /** Longest wait for one Stagera call. */
  upstreamTimeoutMs: number;
  /** Largest Stagera reply the server will pass on. */
  maxUpstreamBytes: number;
  /** "fake" when running against the made-up Stagera (npm run dev:fake). */
  mode: "live" | "fake" | "hosted";
  sessionSecret?: string;
  redirectUri?: string;
  clientId?: string;
};

export const UPSTREAM_TIMEOUT_MS = 30_000;
export const MAX_UPSTREAM_BYTES = 10 * 1024 * 1024;

export const DEFAULT_PORT = 8719;

/** Explicit fake runs never use real credentials, hosts, or session files. */
export function selectMode(fake: boolean, env: Record<string, string | undefined>): StarterConfig["mode"] {
  if (fake) return "fake";
  if (env.STAGERA_MODE === "hosted" || env.STAGERA_CLIENT_ID) return "hosted";
  if (env.STAGERA_MODE && env.STAGERA_MODE !== "local" && env.STAGERA_MODE !== "live") {
    throw new Error("Set STAGERA_MODE to hosted or local. Use npm run dev:fake for made-up data.");
  }
  return "live";
}

// From https://app.stagera.ai/api/v2/openapi.json `servers`: the direct URL
// is the one recommended for scripted calls, since the app.stagera.ai alias
// may be challenged by bot protection.
export const STAGERA_API_BASE = "https://dkgkqkkoqriebjlaufcx.supabase.co/functions/v1/api/v2";

// From https://mcp.stageraos.dev/.well-known/oauth-protected-resource and the
// authorization server metadata it points to.
const ISSUER = "https://dkgkqkkoqriebjlaufcx.supabase.co/auth/v1";
export const STAGERA_AUTH_SERVER: AuthServerEndpoints = {
  issuer: ISSUER,
  authorizationEndpoint: `${ISSUER}/oauth/authorize`,
  tokenEndpoint: `${ISSUER}/oauth/token`,
  registrationEndpoint: `${ISSUER}/oauth/clients/register`,
};
export const STAGERA_RESOURCE = "https://mcp.stageraos.dev/mcp";
export const STAGERA_SCOPES = ["openid", "email", "profile", "offline_access"] as const;
export const CLIENT_NAME = "Stagera starter app";

export function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw === "") return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("STAGERA_STARTER_PORT must be a whole number from 1024 to 65535");
  }
  return port;
}

export function productionConfig(rootDir: string, env: { STAGERA_STARTER_PORT?: string } = {}): StarterConfig {
  return {
    port: parsePort(env.STAGERA_STARTER_PORT),
    apiBase: STAGERA_API_BASE,
    authServer: STAGERA_AUTH_SERVER,
    resource: STAGERA_RESOURCE,
    scopes: STAGERA_SCOPES,
    clientName: CLIENT_NAME,
    stateDir: stateDirFor(rootDir),
    actionsAllowlistPath: resolve(rootDir, "stagera.actions.json"),
    upstreamTimeoutMs: UPSTREAM_TIMEOUT_MS,
    maxUpstreamBytes: MAX_UPSTREAM_BYTES,
    mode: "live",
  };
}

/** Tests point the same code at the in-process fakes. */
export function testConfig(
  overrides: Pick<StarterConfig, "apiBase" | "authServer" | "stateDir"> & Partial<StarterConfig>,
): StarterConfig {
  return {
    port: 0,
    actionsAllowlistPath: resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "stagera.actions.json"),
    upstreamTimeoutMs: UPSTREAM_TIMEOUT_MS,
    maxUpstreamBytes: MAX_UPSTREAM_BYTES,
    mode: "live",
    resource: STAGERA_RESOURCE,
    scopes: STAGERA_SCOPES,
    clientName: CLIENT_NAME,
    ...overrides,
  };
}

export function hostedConfig(rootDir: string, env: {
  STAGERA_CLIENT_ID?: string;
  STAGERA_REDIRECT_URI?: string;
  STAGERA_SESSION_SECRET?: string;
  PORT?: string;
} = process.env as NodeJS.ProcessEnv): StarterConfig {
  if (!env.STAGERA_CLIENT_ID?.trim()) throw new Error("STAGERA_CLIENT_ID is required for hosted mode");
  if (!env.STAGERA_REDIRECT_URI?.trim()) throw new Error("STAGERA_REDIRECT_URI is required for hosted mode");
  if (!env.STAGERA_SESSION_SECRET || Buffer.byteLength(env.STAGERA_SESSION_SECRET.trim()) < 32) {
    throw new Error("STAGERA_SESSION_SECRET is required and must be at least 32 bytes long");
  }
  const callback = URL.parse(env.STAGERA_REDIRECT_URI);
  const localHttp = callback?.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(callback.hostname);
  if (!callback || (!localHttp && callback.protocol !== "https:") || callback.href !== callback.origin + "/oauth/callback") {
    throw new Error("STAGERA_REDIRECT_URI must be https://your-host/oauth/callback. HTTP is allowed only on loopback.");
  }
  const port = env.PORT === undefined ? DEFAULT_PORT : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || (env.PORT !== undefined && !/^\d+$/.test(env.PORT))) {
    throw new Error("PORT must be a whole number from 1 to 65535");
  }
  return {
    port,
    apiBase: STAGERA_API_BASE,
    authServer: STAGERA_AUTH_SERVER,
    resource: STAGERA_RESOURCE,
    scopes: STAGERA_SCOPES,
    clientName: CLIENT_NAME,
    stateDir: stateDirFor(rootDir),
    actionsAllowlistPath: resolve(rootDir, "stagera.actions.json"),
    upstreamTimeoutMs: UPSTREAM_TIMEOUT_MS,
    maxUpstreamBytes: MAX_UPSTREAM_BYTES,
    mode: "hosted",
    sessionSecret: env.STAGERA_SESSION_SECRET,
    redirectUri: callback.href,
    clientId: env.STAGERA_CLIENT_ID.trim(),
  };
}
