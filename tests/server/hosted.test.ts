import { describe, expect, it } from "vitest";
import { hostedConfig, selectMode } from "../../server/config";
import { ABSOLUTE_TIMEOUT_MS, HostedSessionManager, IDLE_TIMEOUT_MS } from "../../server/modes/hosted";
import { landing } from "../fakes/harness";
import { fixture } from "./fixture";

const env = {
  STAGERA_CLIENT_ID: "sample",
  STAGERA_REDIRECT_URI: "http://localhost:8080/oauth/callback",
  STAGERA_SESSION_SECRET: "01234567890123456789012345678912",
  PORT: "8080",
};

describe("mode selection and hosted configuration", () => {
  it("gives an explicit fake run precedence over complete and partial hosted settings", () => {
    expect(selectMode(true, { ...env, STAGERA_MODE: "hosted" })).toBe("fake");
    expect(selectMode(true, { STAGERA_CLIENT_ID: "sample" })).toBe("fake");
    expect(selectMode(false, env)).toBe("hosted");
    expect(selectMode(false, {})).toBe("live");
  });

  it("requires hosted settings and the callback route served by this app", () => {
    expect(() => hostedConfig("/tmp", {})).toThrow("STAGERA_CLIENT_ID");
    expect(() => hostedConfig("/tmp", { STAGERA_CLIENT_ID: "sample" })).toThrow("STAGERA_REDIRECT_URI");
    expect(() => hostedConfig("/tmp", { ...env, STAGERA_SESSION_SECRET: "short" })).toThrow("32 bytes");
    for (const PORT of ["0", "-1", "65536", "1.5", "bad"]) {
      expect(() => hostedConfig("/tmp", { ...env, PORT })).toThrow("PORT");
    }
    for (const STAGERA_REDIRECT_URI of [
      "bad", "https://example.org/callback", "https://user@example.org/oauth/callback",
      "http://example.org/oauth/callback", "https://example.org/oauth/callback?test=1",
    ]) {
      expect(() => hostedConfig("/tmp", { ...env, STAGERA_REDIRECT_URI })).toThrow("STAGERA_REDIRECT_URI");
    }
    expect(hostedConfig("/tmp", env)).toMatchObject({ mode: "hosted", port: 8080 });
    const url = "https://example.org/oauth/callback";
    expect(hostedConfig("/tmp", { ...env, STAGERA_REDIRECT_URI: url }).redirectUri).toBe(url);
  });
});

describe("hosted sign-in over HTTP", () => {
  it("requires matching state, consumes it once, and returns two independent Set-Cookie headers", async ({ onTestFinished }) => {
    const h = await fixture({ hosted: true });
    onTestFinished(h.close);
    const login = await h.begin();
    for (const wrong of ["", "STAGERA_OAUTH_STATE=wrong"]) {
      expect(await landing(await login.finish(wrong))).toBe("/?signin_error=state_mismatch");
    }
    const response = await login.finish();
    expect(await landing(response)).toBe("/");
    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(2);
    expect(cookies[0]).toContain("Max-Age=0");
    expect(cookies[1]).toMatch(/STAGERA_SESSION=.*HttpOnly.*SameSite=Lax.*Secure/);
    expect(await landing(await login.finish())).toBe("/?signin_error=state_mismatch");
    expect(h.auth.tokenRequests).toHaveLength(1);
  });

  it("isolates browser sessions, rejects altered cookies and denies both writes", async ({ onTestFinished }) => {
    const identities = new Map<string, number>();
    const h = await fixture({ hosted: true, api: (_path, init) => {
      const key = new Headers(init.headers).get("authorization") ?? "";
      if (!identities.has(key)) identities.set(key, identities.size + 1);
      return Response.json({ data: { user: identities.get(key) } });
    } });
    onTestFinished(h.close);
    const a = await h.login();
    const b = await h.login();
    const me = (cookie: string) => h.request("/api/stagera/me", cookie);
    expect(await (await me(a)).json()).toEqual({ data: { user: 1 } });
    expect(await (await me(b)).json()).toEqual({ data: { user: 2 } });
    expect((await me(a + "x")).status).toBe(401);
    expect(await (await h.request("/api/session", a)).json()).toMatchObject({ mode: "hosted", signedIn: true, enabledActions: [] });
    for (const step of ["prepare", "execute"]) {
      const res = await h.request("/api/actions/" + step, a, "POST", {});
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }
    await h.request("/api/signout", a, "POST");
    expect((await me(a)).status).toBe(401);
    expect(await (await me(b)).json()).toEqual({ data: { user: 2 } });
    const replaced = await h.login(b);
    expect((await me(b)).status).toBe(401);
    expect((await me(replaced)).status).toBe(200);
  });

  it("expires idle and active sessions and evicts the least recently used at capacity", async ({ onTestFinished }) => {
    const h = await fixture({
      hosted: true,
      hostedSessions: (oauth, config, now) => new HostedSessionManager(oauth, config, now, 2),
    });
    onTestFinished(h.close);
    const a = await h.login();
    const b = await h.login();
    const state = async (cookie: string) => (await h.request("/api/session", cookie)).json();
    await state(a);
    const c = await h.login();
    expect(await state(b)).toMatchObject({ signedIn: false });
    const end = h.clock.now + ABSOLUTE_TIMEOUT_MS;
    while (h.clock.now < end) {
      expect(await state(a)).toMatchObject({ signedIn: true });
      h.clock.now += IDLE_TIMEOUT_MS / 2;
      if (h.clock.now === end - IDLE_TIMEOUT_MS) expect(await state(c)).toMatchObject({ signedIn: false });
    }
    expect(await state(a)).toMatchObject({ signedIn: false });
  });

  it("drops a revoked connection without retrying or disturbing another user", async ({ onTestFinished }) => {
    const h = await fixture({ hosted: true, api: (path) => path === "/revoked"
      ? Response.json({ error: { code: "app_access_revoked" } }, { status: 401 })
      : Response.json({ data: {} }) });
    onTestFinished(h.close);
    const a = await h.login();
    const b = await h.login();
    const revoked = await h.request("/api/stagera/revoked", a);
    expect(await revoked.json()).toMatchObject({ error: { code: "signed_out" } });
    expect((await h.request("/api/stagera/me", a)).status).toBe(401);
    expect((await h.request("/api/stagera/me", b)).status).toBe(200);
    expect(h.auth.tokenRequests).toHaveLength(2);
  });
});
