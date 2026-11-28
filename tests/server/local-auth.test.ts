// The one-time link and the local cookie, and /oauth/start's site check.
// Sabotage for this group: in server/app.ts skip the cookie check
// (hasLocalKey returns true). "refuses every API route and /oauth/start
// without the cookie" and "refuses a wrong cookie" go red.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { landing, startHarness, STARTER_HEADER, type Harness } from "../fakes/harness";

let h: Harness;
beforeEach(async () => {
  h = await startHarness();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await h.close();
});

const API_ROUTES: [string, string][] = [
  ["GET", "/api/session"],
  ["POST", "/api/signout"],
  ["GET", "/api/stagera/account_settings"],
  ["POST", "/api/actions/prepare"],
  ["POST", "/api/actions/execute"],
  ["GET", "/api/anything"],
];

function secretOf(): string {
  return new URL(h.app.loginUrl).searchParams.get("k") ?? "";
}

describe("local authentication", () => {
  it("prints a link with a 32 byte secret", () => {
    const url = new URL(h.app.loginUrl);
    expect(url.origin).toBe(h.app.url);
    expect(url.pathname).toBe("/");
    expect(Buffer.from(secretOf(), "base64url").length).toBe(32);
  });

  it("sets an HttpOnly, SameSite=Strict cookie from the link and goes on to /", async () => {
    const res = await fetch(h.app.loginUrl, { redirect: "manual" });
    // A same-origin page carries the browser on, so the Strict cookie is sent
    // even when the link was opened from a file or another app.
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(await landing(res)).toBe("/");
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\//);
  });

  it("refuses every API route and /oauth/start without the cookie", async () => {
    await h.signIn();
    for (const [method, path] of API_ROUTES) {
      const res = await fetch(`${h.app.url}${path}`, { method, headers: STARTER_HEADER, body: method === "POST" ? "{}" : undefined });
      expect(res.status, path).toBe(401);
      expect(((await res.json()) as { error: { code: string } }).error.code, path).toBe("local_key_required");
    }
    const start = await fetch(`${h.app.url}/oauth/start`, { redirect: "manual" });
    expect(start.status).toBe(401);
    expect(h.auth.authorizeRequests).toHaveLength(1);
  });

  it("refuses a wrong cookie and a wrong link", async () => {
    const wrong = { ...STARTER_HEADER, Cookie: "starter_key=" + "A".repeat(43) };
    const res = await fetch(`${h.app.url}/api/session`, { headers: wrong });
    expect(res.status).toBe(401);
    const link = await fetch(`${h.app.url}/?k=${"B".repeat(43)}`, { redirect: "manual" });
    expect(link.status).toBe(401);
    expect(link.headers.get("set-cookie")).toBeNull();
  });

  // Sabotage: read only the first starter_key cookie in server/app.ts; this goes red.
  it("accepts the request when any cookie of that name matches (cookie tossing)", async () => {
    const tossed = `starter_key=${"x".repeat(43)}; ${h.cookie()}; starter_key=junk`;
    const res = await fetch(`${h.app.url}/api/session`, { headers: { ...STARTER_HEADER, Cookie: tossed } });
    expect(res.status).toBe(200);
    const none = await fetch(`${h.app.url}/api/session`, { headers: { ...STARTER_HEADER, Cookie: "starter_key=a; starter_key=b" } });
    expect(none.status).toBe(401);
  });

  it("shows a plain page asking for the terminal link", async () => {
    const res = await fetch(`${h.app.url}/`);
    expect(res.status).toBe(401);
    expect(await res.text()).toContain("Open the link printed in your terminal.");
  });

  it("refuses /oauth/start from another site", async () => {
    const res = await fetch(`${h.app.url}/oauth/start`, {
      redirect: "manual",
      headers: { Cookie: h.cookie(), "Sec-Fetch-Site": "cross-site" },
    });
    expect(res.status).toBe(403);
    const sameSite = await fetch(`${h.app.url}/oauth/start`, { redirect: "manual", headers: { Cookie: h.cookie(), "Sec-Fetch-Site": "same-site" } });
    expect(sameSite.status).toBe(403);
    const ok = await fetch(`${h.app.url}/oauth/start`, { redirect: "manual", headers: { Cookie: h.cookie(), "Sec-Fetch-Site": "same-origin" } });
    expect(ok.status).toBe(302);
  });

  it("never puts the secret in a log line or a response body", async () => {
    const lines: string[] = [];
    const capture = (chunk: unknown) => {
      lines.push(String(chunk));
      return true;
    };
    vi.spyOn(process.stdout, "write").mockImplementation(capture);
    vi.spyOn(process.stderr, "write").mockImplementation(capture);
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(" ")));
    const bodies: string[] = [];
    bodies.push(await (await fetch(h.app.loginUrl, { redirect: "manual" })).text());
    bodies.push(await (await fetch(`${h.app.url}/?k=wrong`)).text());
    bodies.push(await (await h.fetchApp("/api/session")).text());
    await h.signIn();
    bodies.push(await (await h.fetchApp("/api/stagera/account_settings")).text());
    vi.restoreAllMocks();
    const secret = secretOf();
    for (const body of bodies) expect(body).not.toContain(secret);
    expect(lines.join("\n")).not.toContain(secret);
  });
});
