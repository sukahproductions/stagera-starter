// Starts the local server on 127.0.0.1. In dev it serves the pages through
// Vite (same port, so one command runs everything); in start mode it serves
// the built files from dist/; tests run it with no page server at all.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { LocalSessionManager } from "./auth";
import { HostedSessionManager } from "./modes/hosted";
import type { SessionManager } from "./modes";
import { loadActionNames, PreparedStore } from "./actions";
import type { Duplex } from "node:stream";
import { createHandler, hasLocalKeyCookie, hostAllowed, type PagesMode } from "./app";
import { writeOpenerFile } from "./open-link";
import type { StarterConfig } from "./config";
import { OAuthClient } from "./oauth";
import { forgetSecret, registerSecret } from "./log";
import { FileStore } from "./session-store";

export type RunningStarter = {
  url: string;
  port: number;
  /** Only built pages in hosted mode use a public listener. */
  address: string;
  /** The one-time link that signs a browser in to this app (printed once by main.ts). */
  loginUrl: string;
  apiBase: string;
  auth: SessionManager;
  /** Writes the owner-only page that forwards a browser to loginUrl; returns its path. */
  writeOpenerFile: () => string;
  close: () => Promise<void>;
};

export type StartOptions = {
  now?: () => number;
  fetch?: typeof fetch;
  /** Replace the built-in single-process session manager when hosting. */
  hostedSessions?: (oauth: OAuthClient, config: StarterConfig, now: () => number) => SessionManager;
  /** "dev" mounts Vite, "static" serves dist/, "none" serves no pages. */
  pages?: PagesMode;
  /** Where the built pages are (start mode). Defaults to dist/. */
  distDir?: string;
};

/** The local port is taken, usually by another run of this app. */
export class PortInUseError extends Error {
  constructor(readonly port: number) {
    super(`Port ${port} is already in use, most likely by another run of this app (often npm run dev:fake). Stop that run with Ctrl+C in its terminal, then try again.`);
  }
}

/** Only this machine can reach the server. */
export const LISTEN_HOST = "127.0.0.1";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
};

/** SHA-256 (base64) of each inline script in an HTML page, for a CSP script-src. */
export function inlineScriptHashes(page: string): string[] {
  const hashes: string[] = [];
  for (const match of page.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    const body = match[1] ?? "";
    if (body.trim()) hashes.push(createHash("sha256").update(body).digest("base64"));
  }
  return hashes;
}

function notFound(_req: IncomingMessage, res: ServerResponse): void {
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
}

function staticPages(dist: string): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    let path: string;
    try {
      path = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
    } catch {
      notFound(req, res);
      return;
    }
    const file = normalize(join(dist, path));
    const inside = file.startsWith(dist + sep);
    const target = inside && existsSync(file) && extname(file) ? file : join(dist, "index.html");
    if (!existsSync(target)) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Run npm run build first, or use npm run dev.");
      return;
    }
    res.writeHead(200, { "Content-Type": TYPES[extname(target)] ?? "application/octet-stream" });
    res.end(readFileSync(target));
  };
}

export async function startStarterServer(config: StarterConfig, options: StartOptions = {}): Promise<RunningStarter> {
  const now = options.now ?? Date.now;
  const oauth = new OAuthClient(config, options.fetch ?? fetch);
  const prepared = new PreparedStore(now);
  const actionNames = loadActionNames(join(ROOT, "spec", "actions.json"));
  const store = config.mode === "hosted" ? null : new FileStore(config.stateDir);

  let fallback: (req: IncomingMessage, res: ServerResponse) => void = notFound;
  let closeVite: (() => Promise<void>) | null = null;
  const server = createServer();
  let boundPort = config.port;

  // The callback must be the exact loopback URI the client was registered
  // with, so the server listens first and builds the URI from its real port.
  await new Promise<void>((resolveListen, reject) => {
    server.once("error", (err: NodeJS.ErrnoException) => reject(err.code === "EADDRINUSE" ? new PortInUseError(config.port) : err));
    const publicHost = config.mode === "hosted" && options.pages === "static";
    server.listen(config.port, publicHost ? "0.0.0.0" : LISTEN_HOST, () => resolveListen());
  });
  const bound = server.address() as AddressInfo;
  boundPort = bound.port;
  const launchSecret = randomBytes(32).toString("base64url");
  // From here on, any log line that would contain it is redacted.
  registerSecret(launchSecret);
  const auth = store
    ? new LocalSessionManager(oauth, store, `http://127.0.0.1:${boundPort}/oauth/callback`, now)
    : options.hostedSessions?.(oauth, config, now) ?? new HostedSessionManager(oauth, config, now);
  let devScriptHashes: string[] = [];
  // Forwarding pages for the browser (server/open-link.ts): a leftover from an
  // earlier run is removed now, a new one once the link is used, and all at close.
  if (store) for (const name of store.list()) if (/^open-[0-9a-f]+\.html$/.test(name)) store.remove(name);
  const openers = new Set<string>();
  const removeOpeners = () => {
    if (store) for (const name of openers) store.remove(name);
    openers.clear();
  };

  if (options.pages === "dev") {
    const { createServer: createVite } = await import("vite");
    const vite = await createVite({
      root: ROOT,
      server: { middlewareMode: true, hmr: { server } },
      appType: "spa",
    });
    fallback = (req, res) => vite.middlewares(req, res, () => notFound(req, res));
    closeVite = () => vite.close();
    // The inline scripts Vite adds to index.html (React's refresh preamble),
    // so the dev policy can allow exactly them by hash.
    const page = await vite.transformIndexHtml("/", readFileSync(join(ROOT, "index.html"), "utf8"));
    devScriptHashes = inlineScriptHashes(page);
    // The live-reload websocket skips the request handler, so it gets the
    // same Host and cookie checks here; Vite only sees an upgrade that passes.
    const viteUpgrades = server.listeners("upgrade") as ((...args: unknown[]) => void)[];
    server.removeAllListeners("upgrade");
    server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      if (!hostAllowed(req, boundPort) || (config.mode !== "hosted" && !hasLocalKeyCookie(req, launchSecret))) {
        socket.destroy();
        return;
      }
      for (const listener of viteUpgrades) listener.call(server, req, socket, head);
    });
  } else if (options.pages === "static") {
    fallback = staticPages(options.distDir ?? join(ROOT, "dist"));
  }

  server.on(
    "request",
    createHandler({
      config,
      port: () => boundPort,
      auth,
      prepared,
      actionNames,
      fetch: options.fetch ?? fetch,
      pages: options.pages ?? "none",
      launchSecret,
      devScriptHashes: () => devScriptHashes,
      onLoginLinkUsed: removeOpeners,
      fallback,
    }),
  );

  return {
    url: `http://127.0.0.1:${boundPort}`,
    port: boundPort,
    address: bound.address,
    loginUrl: `http://127.0.0.1:${boundPort}/?k=${launchSecret}`,
    apiBase: config.apiBase,
    auth,
    writeOpenerFile: () => {
      if (!store) return "";
      const opener = writeOpenerFile(store, `http://127.0.0.1:${boundPort}/?k=${launchSecret}`);
      openers.add(opener.name);
      return opener.path;
    },
    close: async () => {
      auth.close();
      prepared.clear();
      forgetSecret(launchSecret);
      removeOpeners();
      if (closeVite) await closeVite();
      await new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => done());
      });
    },
  };
}
