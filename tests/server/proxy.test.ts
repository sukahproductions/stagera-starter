// Sabotage for this group: in server/proxy.ts let validateReadPath accept any
// path (return ok for everything). "refuses paths that could leave the API"
// goes red. A second sabotage, allowing POST through /api/stagera, turns
// "refuses every write through the read proxy" red.
import { request } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { upstreamUrl, validateReadPath } from "../../server/proxy";
import { startHarness, type Harness } from "../fakes/harness";

let h: Harness;

beforeEach(async () => {
  h = await startHarness();
  await h.signIn();
});

afterEach(async () => {
  await h.close();
});

function upstreamCount(): number {
  return h.api.requests.length;
}

function rawRequest(path: string, headers: Record<string, string>): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: h.app.port, path, headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end();
  });
}

describe("the local proxy", () => {
  it("forwards a read with its query to the fixed API base", async () => {
    const res = await h.fetchApp("/api/stagera/events?limit=5&status=confirmed");
    expect(res.status).toBe(200);
    const upstream = h.api.requests.at(-1);
    expect(upstream?.method).toBe("GET");
    expect(upstream?.path).toBe("/functions/v1/api/v2/events");
    expect(upstream?.search).toBe("?limit=5&status=confirmed");
  });

  it("refuses every write through the read proxy", async () => {
    const before = upstreamCount();
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const res = await h.fetchApp("/api/stagera/events", { method, body: method === "DELETE" ? undefined : "{}" });
      expect(res.status, method).toBe(405);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe("read_only_proxy");
      expect(body.error.message).toMatch(/prepare/);
    }
    const execute = await h.fetchApp("/api/stagera/actions/crew/assign/execute", { method: "POST", body: "{}" });
    expect(execute.status).toBe(405);
    const prepare = await h.fetchApp("/api/stagera/actions/crew/assign/prepare", { method: "POST", body: "{}" });
    expect(prepare.status).toBe(405);
    const getAction = await h.fetchApp("/api/stagera/actions/crew/assign/execute");
    expect(getAction.status).toBe(400);
    expect(upstreamCount()).toBe(before);
  });

  it("refuses paths that could leave the API", async () => {
    const before = upstreamCount();
    const bad = [
      "/api/stagera/../oauth/token",
      "/api/stagera/%2e%2e/secret",
      "/api/stagera/events%2F..%2F..",
      "/api/stagera//evil.example/x",
      "/api/stagera/@evil.example",
      "/api/stagera/events\\..\\x",
      "/api/stagera/http:/evil.example",
      `/api/stagera/${"a".repeat(600)}`,
      "/api/stagera/",
    ];
    for (const path of bad) {
      // Sent byte for byte: fetch would normalize dot segments first.
      const status = await rawRequest(path, { Host: `127.0.0.1:${h.app.port}`, "X-Starter": "1", Cookie: h.cookie() });
      expect([400, 404], path).toContain(status);
    }
    expect(upstreamCount()).toBe(before);
  });

  it("builds upstream URLs only under the configured base", () => {
    const base = "https://example.supabase.co/functions/v1/api/v2";
    expect(upstreamUrl(base, "/events", "?limit=1").toString()).toBe(
      "https://example.supabase.co/functions/v1/api/v2/events?limit=1",
    );
    expect(() => upstreamUrl(base, "/../../auth/v1/token", "")).toThrow();
    expect(() => upstreamUrl(base, "//evil.example/x", "")).toThrow();
    expect(validateReadPath("/events/8f7c2c1e-1111-4a2b-9c3d-000000000001").ok).toBe(true);
    expect(validateReadPath("/actions/crew/assign/prepare").ok).toBe(false);
    expect(validateReadPath("/events/../x").ok).toBe(false);
    expect(validateReadPath("/events/%2e%2e").ok).toBe(false);
  });

  it("needs the starter header, the right host and no foreign origin", async () => {
    const before = upstreamCount();
    const noHeader = await fetch(`${h.app.url}/api/stagera/events`, { headers: { Cookie: h.cookie() } });
    expect(noHeader.status).toBe(403);
    const foreign = await h.fetchApp("/api/stagera/events", { headers: { Origin: "https://evil.example" } });
    expect(foreign.status).toBe(403);
    const crossSite = await h.fetchApp("/api/stagera/events", { headers: { "Sec-Fetch-Site": "cross-site" } });
    expect(crossSite.status).toBe(403);
    const sameOrigin = await h.fetchApp("/api/stagera/events", { headers: { Origin: h.app.url } });
    expect(sameOrigin.status).toBe(200);
    expect(upstreamCount()).toBe(before + 1);
  });

  it("refuses a request whose Host is not this machine (DNS rebinding)", async () => {
    expect(await rawRequest("/api/session", { Host: "evil.example", "X-Starter": "1" })).toBe(421);
    expect(await rawRequest("/oauth/start", { Host: "evil.example" })).toBe(421);
  });

  it("never forwards the browser's own credentials or cookies", async () => {
    await h.fetchApp("/api/stagera/events", {
      headers: { Authorization: "Bearer browser-supplied", Cookie: `${h.cookie()}; sid=browser` },
    });
    const upstream = h.api.requests.at(-1);
    expect(String(upstream?.headers.authorization)).toMatch(/^Bearer fake-access-/);
    expect(upstream?.headers.cookie).toBeUndefined();
  });
});
