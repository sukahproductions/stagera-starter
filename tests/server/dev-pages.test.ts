// Real `npm run dev` pages: the local server with Vite's own middleware.
// Sabotage for this group: in server/app.ts let every page path through
// (isRefusedPagePath always false). "refuses the paths that once served the
// token file" goes red. Second sabotage: drop `server.fs.deny` from
// vite.config.ts; "Vite itself denies .env, .stagera and server files" goes red.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testConfig } from "../../server/config";
import { startStarterServer, type RunningStarter } from "../../server/start";
import { cookieFor } from "../fakes/harness";

const root = resolve(__dirname, "../..");
const probeDir = join(root, ".stagera");
const probeFile = join(probeDir, "deny-probe.json");
let app: RunningStarter;
let cookie = "";
let stateDir = "";

function raw(path: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  return new Promise((done, fail) => {
    const req = request({ host: "127.0.0.1", port: app.port, path, headers: { Host: `127.0.0.1:${app.port}`, ...headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => done({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", fail);
    req.end();
  });
}

beforeAll(async () => {
  mkdirSync(probeDir, { recursive: true });
  writeFileSync(probeFile, '{"accessToken":"PROBE-SENTINEL"}');
  stateDir = mkdtempSync(join(tmpdir(), "starter-dev-"));
  app = await startStarterServer(
    testConfig({
      apiBase: "http://127.0.0.1:9/functions/v1/api/v2",
      authServer: { issuer: "http://127.0.0.1:9", authorizationEndpoint: "http://127.0.0.1:9/a", tokenEndpoint: "http://127.0.0.1:9/t", registrationEndpoint: "http://127.0.0.1:9/r" },
      stateDir,
    }),
    { pages: "dev" },
  );
  cookie = await cookieFor(app);
}, 60_000);

afterAll(async () => {
  await app.close();
  rmSync(probeFile, { force: true });
  rmSync(stateDir, { recursive: true, force: true });
});

const ATTACKS = (abs: string) => [
  "/.stagera/deny-probe.json",
  "/.stagera/deny-probe.json?raw",
  "/.stagera/deny-probe.json?import",
  `/@fs/${abs}/.stagera/deny-probe.json`,
  "/server/config.ts",
  "/server/config.ts?raw",
  "/.env",
  "/node_modules/.package-lock.json",
  "/src/../.stagera/deny-probe.json",
  "/src/%2e%2e/.stagera/deny-probe.json",
  "/package.json",
  "/tests/fakes/fixtures.ts",
  "/spec/openapi.json",
];

describe("dev pages", () => {
  it("refuses the paths that once served the token file", async () => {
    const abs = root.replaceAll("\\", "/");
    for (const path of ATTACKS(abs)) {
      const res = await raw(path, { Cookie: cookie, Origin: "http://localhost:5173" });
      expect(res.status, path).toBeGreaterThanOrEqual(400);
      expect(res.body, path).not.toContain("PROBE-SENTINEL");
      expect(res.headers["access-control-allow-origin"], path).toBeUndefined();
    }
  });

  it("still serves the app and its own modules", async () => {
    for (const path of ["/", "/gear", "/jobs/abc", "/src/main.tsx", "/@vite/client", "/spec/actions.json?import"]) {
      const res = await raw(path, { Cookie: cookie });
      expect(res.status, path).toBe(200);
    }
  });

  it("shows the plain page, and nothing else, without the local cookie", async () => {
    for (const path of ["/", "/src/main.tsx", "/gear"]) {
      const res = await raw(path);
      expect(res.status, path).toBe(401);
      expect(res.body).toContain("Open the link printed in your terminal.");
      expect(res.body).not.toContain("script");
    }
  });

  it("sends no CORS headers and the framing and content headers on every page", async () => {
    for (const path of ["/", "/src/main.tsx", "/@vite/client", "/.env"]) {
      const res = await raw(path, { Cookie: cookie, Origin: "http://localhost:3000" });
      const names = Object.keys(res.headers);
      expect(names.filter((n) => n.startsWith("access-control-allow")), path).toEqual([]);
      expect(res.headers["x-frame-options"], path).toBe("DENY");
      const csp = String(res.headers["content-security-policy"]);
      expect(csp, path).toContain("frame-ancestors 'none'");
      // React's refresh preamble is allowed by hash, never by 'unsafe-inline'.
      expect(csp, path).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
      expect(csp, path).not.toMatch(/script-src[^;]*unsafe-inline/);
      expect(res.headers["referrer-policy"], path).toBe("no-referrer");
      expect(res.headers["x-content-type-options"], path).toBe("nosniff");
      expect(res.headers["cross-origin-opener-policy"], path).toBe("same-origin");
    }
  });
});

describe("Vite on its own (second layer)", () => {
  let vite: ViteDevServer;
  let port = 0;
  beforeAll(async () => {
    vite = await createServer({ root, configFile: join(root, "vite.config.ts"), server: { port: 0, host: "127.0.0.1", strictPort: false }, logLevel: "silent" });
    await vite.listen();
    const address = vite.httpServer?.address();
    port = typeof address === "object" && address ? address.port : 0;
  }, 60_000);
  afterAll(async () => {
    await vite.close();
  });

  it("Vite itself denies .env, .stagera and server files and sends no CORS header", async () => {
    const abs = root.replaceAll("\\", "/");
    const envProbe = join(root, ".env.deny-probe");
    writeFileSync(envProbe, "PROBE-SENTINEL=1");
    // Inside src/, which fs.allow permits, only fs.deny stops a .stagera folder.
    const srcProbeDir = join(root, "src", ".stagera");
    mkdirSync(srcProbeDir, { recursive: true });
    writeFileSync(join(srcProbeDir, "deny-probe.json"), '{"accessToken":"PROBE-SENTINEL"}');
    try {
      for (const path of [
        "/src/.stagera/deny-probe.json",
        "/src/.stagera/deny-probe.json?raw",
        `/@fs/${abs}/src/.stagera/deny-probe.json`,
        "/.stagera/deny-probe.json",
        "/.stagera/deny-probe.json?raw",
        `/@fs/${abs}/.stagera/deny-probe.json`,
        "/server/config.ts?raw",
        `/@fs/${abs}/server/config.ts`,
        "/.env.deny-probe?raw",
      ]) {
        const res = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { Origin: "http://localhost:5173" } });
        const body = await res.text();
        expect(res.status, path).toBeGreaterThanOrEqual(400);
        expect(body, path).not.toContain("PROBE-SENTINEL");
        expect(body, path).not.toContain("STAGERA_API_BASE");
        expect(res.headers.get("access-control-allow-origin"), path).toBeNull();
      }
    } finally {
      rmSync(envProbe, { force: true });
      rmSync(srcProbeDir, { recursive: true, force: true });
    }
  });
});

// Sabotage for this group: in server/start.ts skip the upgrade guard (pass
// every upgrade to Vite). "refuses a live-reload socket without the cookie or
// with a wrong Host" goes red.
describe("the live-reload websocket", () => {
  function upgrade(headers: Record<string, string>, path: string): Promise<number> {
    return new Promise((done) => {
      const req = request({
        host: "127.0.0.1",
        port: app.port,
        path,
        headers: {
          Host: `127.0.0.1:${app.port}`,
          Connection: "Upgrade",
          Upgrade: "websocket",
          "Sec-WebSocket-Version": "13",
          "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
          "Sec-WebSocket-Protocol": "vite-hmr",
          ...headers,
        },
      });
      req.on("upgrade", (res, socket) => {
        socket.destroy();
        done(res.statusCode ?? 0);
      });
      req.on("response", (res) => {
        res.resume();
        done(res.statusCode ?? 0);
      });
      req.on("error", () => done(0));
      req.setTimeout(10_000, () => {
        req.destroy();
        done(-1);
      });
      req.end();
    });
  }

  async function wsPath(): Promise<string> {
    const client = await raw("/@vite/client", { Cookie: cookie });
    const token = /wsToken\s*=\s*"([^"]+)"/.exec(client.body)?.[1] ?? "";
    expect(token.length).toBeGreaterThan(0);
    return `/?token=${token}`;
  }

  it("refuses a live-reload socket without the cookie or with a wrong Host", async () => {
    const path = await wsPath();
    expect(await upgrade({}, path)).toBe(0);
    expect(await upgrade({ Cookie: "starter_key=wrong" }, path)).toBe(0);
    expect(await upgrade({ Cookie: cookie, Host: "evil.example" }, path)).toBe(0);
  });

  it("connects with the cookie and the right Host", async () => {
    expect(await upgrade({ Cookie: cookie }, await wsPath())).toBe(101);
  });
});
