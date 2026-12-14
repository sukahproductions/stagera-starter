// Starter routes (local, made-up data and read-only hosted). The browser only ever talks to this server:
//   GET  /?k=<secret>                    the one-time link: sets the local cookie
//   GET  /oauth/start, /oauth/callback   sign-in (top-level navigation)
//   GET  /api/session                    signed in or not, nothing else
//   POST /api/signout
//   GET  /api/stagera/<path>             reads, forwarded with the token
//   POST /api/actions/prepare            { action, input }   (allowlisted actions)
//   POST /api/actions/execute            { prepared_id }
// Local mode checks a launch cookie. Hosted mode uses a separate sign-in for
// each browser and refuses both action endpoints. Page paths go through
// the page guard, then to the page server.
import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { RefreshUnavailableError, type TokenSession } from "./token-session";
import { isRecord, parsePreparation, validExecution } from "./action-responses";
import type { PreparedStore } from "./actions";
import type { StarterConfig } from "./config";
import { log } from "./log";
import { messages, pageText, type MessageCode } from "./messages";
import { isRefusedPagePath } from "./page-guard";
import { actionPath, upstreamUrl, validateQuery, validateReadPath } from "./proxy";

export type PagesMode = "dev" | "static" | "none";

export type AppDeps = {
  config: StarterConfig;
  port: () => number;
  auth: import("./modes").SessionManager;
  prepared: PreparedStore;
  actionNames: Set<string>;
  fetch: typeof fetch;
  pages: PagesMode;
  /** The per-launch secret in the one-time link and the local cookie. */
  launchSecret: string;
  /** SHA-256 hashes (base64) of the inline scripts Vite adds to index.html in dev. */
  devScriptHashes?: () => readonly string[];
  /** Called when the one-time link is used (main.ts deletes the opener file). */
  onLoginLinkUsed?: () => void;
  fallback: (req: IncomingMessage, res: ServerResponse) => void;
};

export const COOKIE_NAME = "starter_key";
const BODY_LIMIT = 65_536;
const PASS_HEADERS = ["x-request-id", "x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset", "retry-after"];

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: MessageCode,
  ) {
    super(code);
  }
}

/**
 * The headers every response carries, pages and API alike. Dev needs Vite's
 * websocket for reloads and React's inline refresh preamble; that preamble is
 * allowed by its exact SHA-256 hash (worked out at start), never by
 * 'unsafe-inline'.
 */
export function securityHeaders(pages: PagesMode, port: number, devScriptHashes: readonly string[] = []): Record<string, string> {
  const csp =
    pages === "dev"
      ? [
          "default-src 'self'",
          ["script-src 'self'", ...devScriptHashes.map((h) => `'sha256-${h}'`)].join(" "),
          `connect-src 'self' ws://127.0.0.1:${port} ws://localhost:${port}`,
          "img-src 'self' data:",
          "style-src 'self' 'unsafe-inline'",
          "object-src 'none'",
          "base-uri 'none'",
          "frame-ancestors 'none'",
          "form-action 'self'",
        ]
      : [
          "default-src 'self'",
          "connect-src 'self'",
          "img-src 'self' data:",
          "style-src 'self' 'unsafe-inline'",
          "object-src 'none'",
          "base-uri 'none'",
          "frame-ancestors 'none'",
          "form-action 'self'",
        ];
  return {
    "Content-Security-Policy": csp.join("; "),
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Opener-Policy": "same-origin",
  };
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

function sendError(res: ServerResponse, status: number, code: MessageCode): void {
  send(res, status, { error: { code, message: messages[code] } });
}

function html(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${pageText.title}</title></head><body>${body}</body></html>`);
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * After the sign-in callback the browser arrives from Stagera's site, so a
 * SameSite=Strict cookie would not be sent on a redirect. This page moves on
 * from our own origin, so the cookie is sent on the next request.
 */
function continueTo(res: ServerResponse, to: string): void {
  const target = escapeHtml(to);
  html(res, 200, `<meta http-equiv="refresh" content="0;url=${target}"><p><a href="${target}">${pageText.continue}</a></p>`);
}

function redirect(res: ServerResponse, location: string): void {
  res.writeHead(302, { Location: location, "Cache-Control": "no-store" });
  res.end();
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk as Buffer);
    size += buffer.length;
    if (size > BODY_LIMIT) throw new HttpError(413, "invalid_body");
    chunks.push(buffer);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("shape");
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "invalid_body");
  }
}

function hasOnlyKeys(body: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(body).every((key) => keys.includes(key));
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Constant-time comparison of two secrets of any length. */
export function sameSecret(given: string | undefined, expected: string): boolean {
  if (!given) return false;
  return timingSafeEqual(digest(given), digest(expected));
}

/** Every value of the named cookie. A page on another local port can add its own (cookie tossing). */
function cookieValues(req: IncomingMessage, name: string): string[] {
  const header = req.headers.cookie ?? "";
  const values: string[] = [];
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) values.push(rest.join("="));
  }
  return values;
}

/** True when any cookie of our name holds the secret (each compared in constant time). */
export function hasLocalKeyCookie(req: IncomingMessage, secret: string): boolean {
  let ok = false;
  for (const value of cookieValues(req, COOKIE_NAME)) if (sameSecret(value, secret)) ok = true;
  return ok;
}

/** The Host header is this server on 127.0.0.1 or localhost (refuses DNS rebinding). */
export function hostAllowed(req: IncomingMessage, port: number): boolean {
  return [`127.0.0.1:${port}`, `localhost:${port}`].includes(String(req.headers.host ?? ""));
}

/** The committed allowlist, read on every use so an edit applies at once. A broken file allows nothing. */
export function enabledActions(path: string): Set<string> {
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (Array.isArray(value) && value.every((item) => typeof item === "string")) return new Set(value as string[]);
  } catch {
    // Fall through: nothing is enabled.
  }
  log("allowlist_unreadable");
  return new Set();
}

async function readLimited(response: Response, max: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new HttpError(502, "upstream_too_large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createHandler(deps: AppDeps): (req: IncomingMessage, res: ServerResponse) => void {
  const hosted = deps.config.mode === "hosted";
  const hostedOrigin = hosted ? new URL(deps.config.redirectUri!).origin : null;
  const allowedOrigins = () => hostedOrigin ? [hostedOrigin] : [`http://127.0.0.1:${deps.port()}`, `http://localhost:${deps.port()}`];
  const availableActions = () => hosted ? [] : [...enabledActions(deps.config.actionsAllowlistPath)].filter((name) => deps.actionNames.has(name));
  const actionEnabled = (name: string) => availableActions().includes(name);

  type Upstream = { status: number; body: unknown; headers: Record<string, string> };
  type CallInit = { method: "GET" | "POST"; body?: string; headers?: Record<string, string>; retryOn401: boolean; outcomeUnknownOnFailure?: boolean };

  function checkSession(req: IncomingMessage, expected: TokenSession | null, sentWrite = false): asserts expected is TokenSession {
    const active = deps.auth.current(req);
    if (active && active === expected) return;
    if (sentWrite) throw new HttpError(504, "outcome_unknown");
    if (active) throw new HttpError(409, "session_changed");
    throw new HttpError(401, "signed_out");
  }

  async function callUpstream(req: IncomingMessage, res: ServerResponse, session: TokenSession | null, url: URL, init: CallInit): Promise<Upstream> {
    checkSession(req, session);
    let rejected: string | undefined;
    for (;;) {
      let bearer: string | null;
      try {
        bearer = await session.accessToken(rejected);
      } catch (err) {
        if (err instanceof RefreshUnavailableError) throw new HttpError(503, err.reconnect ? "reconnect_suggested" : "stagera_unavailable");
        throw err;
      }
      checkSession(req, session);
      if (!bearer) throw new HttpError(401, "signed_out");
      let response: Response;
      let text: string;
      try {
        response = await deps.fetch(url, {
          method: init.method,
          headers: {
            Authorization: `Bearer ${bearer}`,
            Accept: "application/json",
            "User-Agent": "stagera-starter/0.1",
            ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
            ...(init.headers ?? {}),
          },
          body: init.body,
          redirect: "manual",
          signal: AbortSignal.timeout(deps.config.upstreamTimeoutMs),
        });
        text = await readLimited(response, deps.config.maxUpstreamBytes);
      } catch (err) {
        if (init.outcomeUnknownOnFailure) throw new HttpError(504, "outcome_unknown");
        if (err instanceof HttpError) throw err;
        throw new HttpError(502, "upstream_unavailable");
      }
      checkSession(req, session, init.outcomeUnknownOnFailure);
      let body: unknown;
      try {
        body = JSON.parse(text) as unknown;
      } catch {
        if (init.outcomeUnknownOnFailure) throw new HttpError(504, "outcome_unknown");
        throw new HttpError(502, "upstream_not_json");
      }
      const error = isRecord(body) && isRecord(body.error) ? body.error.code : null;
      if ((response.status === 401 || response.status === 403) && (error === "mcp_access_revoked" || error === "app_access_revoked")) {
        deps.auth.signOut(req, res);
        deps.prepared.clear();
        throw new HttpError(401, "signed_out");
      }
      if (response.status === 401 && init.retryOn401 && !rejected) {
        rejected = bearer;
        continue;
      }
      const headers: Record<string, string> = {};
      for (const name of PASS_HEADERS) {
        const value = response.headers.get(name);
        if (value) headers[name] = value;
      }
      return { status: response.status, body, headers };
    }
  }

  async function handleRead(req: IncomingMessage, res: ServerResponse, rawPath: string, rawSearch: string): Promise<void> {
    if (req.method !== "GET") throw new HttpError(405, "read_only_proxy");
    const check = validateReadPath(rawPath);
    if (!check.ok) throw new HttpError(400, check.code);
    if (!validateQuery(rawSearch)) throw new HttpError(400, "invalid_query");
    let url: URL;
    try {
      url = upstreamUrl(deps.config.apiBase, check.path, rawSearch);
    } catch {
      throw new HttpError(400, "invalid_path");
    }
    const session = deps.auth.current(req);
    const upstream = await callUpstream(req, res, session, url, { method: "GET", retryOn401: true });
    checkSession(req, session);
    send(res, upstream.status, upstream.body, upstream.headers);
  }

  async function handlePrepare(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const session = deps.auth.current(req);
    const body = await readJsonBody(req);
    const action = body.action;
    const input = body.input;
    if (!hasOnlyKeys(body, ["action", "input"]) || typeof action !== "string") throw new HttpError(400, "invalid_body");
    if (!deps.actionNames.has(action)) throw new HttpError(404, "unknown_action");
    if (!actionEnabled(action)) throw new HttpError(403, "action_not_enabled");
    if (typeof input !== "object" || input === null || Array.isArray(input)) throw new HttpError(400, "invalid_body");
    const payload = input as Record<string, unknown>;
    const url = upstreamUrl(deps.config.apiBase, actionPath(action, "prepare"), "");
    const upstream = await callUpstream(req, res, session, url, { method: "POST", body: JSON.stringify(payload), retryOn401: true });
    checkSession(req, session);
    if (upstream.status >= 300) {
      const error = isRecord(upstream.body) && upstream.body.error ? upstream.body.error : { code: "prepare_failed" };
      send(res, upstream.status, { error }, upstream.headers);
      return;
    }
    const result = parsePreparation(action, payload, upstream.body);
    if (!result) throw new HttpError(502, "invalid_preview");
    const change = deps.prepared.add({
      action,
      input: payload,
      quoteAmounts: result.quoteAmounts,
      confirmationToken: result.token,
      upstreamExpiresAt: result.expiresAt,
    });
    if (!change) throw new HttpError(410, "prepare_expired");
    log("action_prepared", { action });
    send(res, 201, {
      prepared_id: change.id,
      action,
      expires_at: new Date(change.expiresAt).toISOString(),
      preview: result.preview,
    });
  }

  async function handleExecute(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const session = deps.auth.current(req);
    const body = await readJsonBody(req);
    checkSession(req, session);
    if (!hasOnlyKeys(body, ["prepared_id"]) || typeof body.prepared_id !== "string") {
      throw new HttpError(400, "invalid_body");
    }
    const taken = deps.prepared.take(body.prepared_id);
    if (!taken.ok) throw new HttpError(taken.code === "prepare_expired" ? 410 : 409, taken.code);
    const { change } = taken;
    if (!actionEnabled(change.action)) throw new HttpError(403, "action_not_enabled");
    const url = upstreamUrl(deps.config.apiBase, actionPath(change.action, "execute"), "");
    const upstream = await callUpstream(req, res, session, url, {
      method: "POST",
      body: JSON.stringify(change.input),
      headers: { "X-Stagera-Confirmation": change.confirmationToken, "Idempotency-Key": change.idempotencyKey },
      retryOn401: false,
      outcomeUnknownOnFailure: true,
    });
    checkSession(req, session, true);
    const refused = upstream.status >= 400 && upstream.status < 500;
    const accepted = validExecution(change, upstream.status, upstream.body);
    if (!refused && !accepted) throw new HttpError(504, "outcome_unknown");
    log("action_executed", { action: change.action, status: upstream.status });
    send(res, upstream.status, upstream.body, upstream.headers);
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    for (const [name, value] of Object.entries(securityHeaders(deps.pages, deps.port(), deps.devScriptHashes?.() ?? []))) res.setHeader(name, value);
    const rawUrl = req.url ?? "/";
    const queryAt = rawUrl.indexOf("?");
    const rawPath = queryAt === -1 ? rawUrl : rawUrl.slice(0, queryAt);
    const rawSearch = queryAt === -1 ? "" : rawUrl.slice(queryAt);
    const isApi = rawPath === "/api" || rawPath.startsWith("/api/");

    const hostOk = (hosted && deps.pages !== "dev") || hostAllowed(req, deps.port());
    if (!hostOk) {
      sendError(res, 421, "wrong_host");
      return;
    }

    // Hosted callbacks also require the signed state cookie set at sign-in.
    if (rawPath === "/oauth/callback" && req.method === "GET") {
      const result = await deps.auth.completeSignIn(req, res, new URLSearchParams(rawSearch));
      if (result.ok) deps.prepared.clear();
      continueTo(res, result.ok ? "/" : `/?signin_error=${result.code}`);
      return;
    }

    // The one-time link printed in the terminal.
    const key = rawPath === "/" && req.method === "GET" ? new URLSearchParams(rawSearch).get("k") : null;
    if (!hosted && key !== null) {
      if (!sameSecret(key, deps.launchSecret)) {
        html(res, 401, `<p>${pageText.wrongLink}</p>`);
        return;
      }
      res.setHeader("Set-Cookie", `${COOKIE_NAME}=${deps.launchSecret}; HttpOnly; SameSite=Strict; Path=/`);
      deps.onLoginLinkUsed?.();
      // A same-origin page, not a redirect: the link may have been opened from
      // a file or another app, and a Strict cookie is not sent on a redirect
      // that started somewhere else.
      continueTo(res, "/");
      return;
    }

    if (!hosted && !hasLocalKeyCookie(req, deps.launchSecret)) {
      if (isApi) sendError(res, 401, "local_key_required");
      else html(res, 401, `<p>${pageText.openTerminalLink}</p>`);
      return;
    }

    const site = req.headers["sec-fetch-site"];
    const sameSiteOk = site === undefined || site === "same-origin" || site === "none";

    if (rawPath === "/oauth/start" && req.method === "GET") {
      if (!sameSiteOk) throw new HttpError(403, "foreign_origin");
      try {
        redirect(res, await deps.auth.startSignIn(req, res));
      } catch {
        log("sign_in_refused", { reason: "client_registration_failed" });
        redirect(res, "/?signin_error=client_registration_failed");
      }
      return;
    }

    if (isApi) {
      if (req.headers["x-starter"] !== "1") throw new HttpError(403, "missing_starter_header");
      const origin = req.headers.origin;
      if (origin !== undefined && !allowedOrigins().includes(origin)) throw new HttpError(403, "foreign_origin");
      if (!sameSiteOk) throw new HttpError(403, "foreign_origin");

      if (rawPath === "/api/session" && req.method === "GET") {
        const session = deps.auth.current(req);
        send(res, 200, {
          signedIn: session !== null,
          expiresAt: session?.expiresAt ?? null,
          reconnect: session?.reconnectSuggested ?? false,
          mode: deps.config.mode,
          enabledActions: availableActions(),
        });
        return;
      }
      if (rawPath === "/api/signout" && req.method === "POST") {
        deps.auth.signOut(req, res);
        deps.prepared.clear();
        send(res, 200, { signedIn: false });
        return;
      }
      if (rawPath.startsWith("/api/stagera/") || rawPath === "/api/stagera") {
        await handleRead(req, res, rawPath.slice("/api/stagera".length), rawSearch);
        return;
      }
      if (rawPath === "/api/actions/prepare" && req.method === "POST") {
        if (hosted) throw new HttpError(403, "forbidden");
        await handlePrepare(req, res);
        return;
      }
      if (rawPath === "/api/actions/execute" && req.method === "POST") {
        if (hosted) throw new HttpError(403, "forbidden");
        await handleExecute(req, res);
        return;
      }
      throw new HttpError(404, "not_found");
    }

    if (isRefusedPagePath(rawPath)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    deps.fallback(req, res);
  }

  return (req, res) => {
    route(req, res).catch((err: unknown) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (err instanceof HttpError) {
        sendError(res, err.status, err.code);
        return;
      }
      log("request_failed", { error: err instanceof Error ? err.name : "unknown" });
      sendError(res, 500, "upstream_unavailable");
    });
  };
}
