// Framing, content and referrer headers in start mode (built pages from dist).
// Sabotage for this group: in server/app.ts stop setting the security headers
// (securityHeaders returns {}). Both tests go red.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testConfig } from "../../server/config";
import { startStarterServer, type RunningStarter } from "../../server/start";
import { cookieFor } from "../fakes/harness";

let app: RunningStarter;
let cookie = "";
let dir = "";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "starter-dist-"));
  mkdirSync(join(dir, "dist", "assets"), { recursive: true });
  writeFileSync(join(dir, "dist", "index.html"), "<!doctype html><title>t</title><div id=root></div>");
  writeFileSync(join(dir, "dist", "assets", "app.js"), "console.log(1)");
  app = await startStarterServer(
    testConfig({
      apiBase: "http://127.0.0.1:9/functions/v1/api/v2",
      authServer: { issuer: "http://127.0.0.1:9", authorizationEndpoint: "http://127.0.0.1:9/a", tokenEndpoint: "http://127.0.0.1:9/t", registrationEndpoint: "http://127.0.0.1:9/r" },
      stateDir: join(dir, "state"),
    }),
    { pages: "static", distDir: join(dir, "dist") },
  );
  cookie = await cookieFor(app);
});

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

const STRICT = [
  "default-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data:;",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
];

describe("start mode headers", () => {
  it("sends the strict policy on every page", async () => {
    for (const path of ["/", "/gear", "/assets/app.js", "/.env"]) {
      const res = await fetch(`${app.url}${path}`, { headers: { Cookie: cookie } });
      const csp = res.headers.get("content-security-policy") ?? "";
      for (const part of STRICT) expect(csp, `${path}: ${part}`).toContain(part);
      expect(csp, path).not.toContain("unsafe-eval");
      expect(csp, path).not.toContain("https:");
      expect(res.headers.get("x-frame-options"), path).toBe("DENY");
      expect(res.headers.get("referrer-policy"), path).toBe("no-referrer");
      expect(res.headers.get("x-content-type-options"), path).toBe("nosniff");
      expect(res.headers.get("cross-origin-opener-policy"), path).toBe("same-origin");
    }
  });

  it("sends them on the API, the sign-in pages and the plain page too", async () => {
    for (const [path, headers] of [
      ["/api/session", { Cookie: cookie, "X-Starter": "1" }],
      ["/api/session", {}],
      ["/oauth/callback?state=x", {}],
      ["/", {}],
    ] as const) {
      const res = await fetch(`${app.url}${path}`, { headers, redirect: "manual" });
      expect(res.headers.get("x-frame-options"), path).toBe("DENY");
      expect(res.headers.get("content-security-policy") ?? "", path).toContain("frame-ancestors 'none'");
    }
  });
});
