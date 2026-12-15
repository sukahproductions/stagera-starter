// Sabotage for this group: skip the state comparison in server/auth.ts
// completeSignIn (accept any state). "refuses a callback whose state does not
// match" and "refuses a callback with no state" go red (seen red 2026-11-27).
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { landing, startHarness, type Harness } from "../fakes/harness";

let h: Harness;

beforeEach(async () => {
  h = await startHarness();
});

afterEach(async () => {
  await h.close();
});

describe("sign-in with OAuth 2.1, PKCE and a loopback callback", () => {
  it("signs in end to end with PKCE S256 and the scopes Stagera accepts", async () => {
    const done = await h.signIn();
    // A same-origin page carries the browser on, so the SameSite=Strict cookie is sent.
    expect(done.status).toBe(200);
    expect(await landing(done)).toBe("/");

    expect(h.auth.registrations).toBe(1);
    const client = [...h.auth.clients.values()][0];
    expect(client?.redirectUris).toEqual([`http://127.0.0.1:${h.app.port}/oauth/callback`]);

    const authorize = h.auth.authorizeRequests[0];
    expect(authorize?.get("response_type")).toBe("code");
    expect(authorize?.get("code_challenge_method")).toBe("S256");
    expect(authorize?.get("scope")).toBe("openid email profile offline_access");
    expect(authorize?.get("resource")).toBe("https://mcp.stageraos.dev/mcp");
    expect(authorize?.get("redirect_uri")).toBe(`http://127.0.0.1:${h.app.port}/oauth/callback`);
    expect((authorize?.get("state") ?? "").length).toBeGreaterThanOrEqual(32);

    const token = h.auth.tokenRequests[0];
    const verifier = token?.get("code_verifier") ?? "";
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier.length).toBeLessThanOrEqual(128);
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    expect(challenge).toBe(authorize?.get("code_challenge"));
    expect(token?.get("client_secret")).toBeNull();

    const session = await h.fetchApp("/api/session");
    const body = (await session.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["enabledActions", "expiresAt", "mode", "reconnect", "signedIn"]);
    expect(body.enabledActions).toEqual(["crew.assign"]);
    expect(body.mode).toBe("live");
    expect(body.reconnect).toBe(false);
    expect(body.signedIn).toBe(true);

    const read = await h.fetchApp("/api/stagera/account_settings");
    expect(read.status).toBe(200);
    const upstream = h.api.requests.at(-1);
    expect(upstream?.path).toBe("/functions/v1/api/v2/account_settings");
    expect(String(upstream?.headers.authorization)).toMatch(/^Bearer fake-access-/);
  });

  it("reuses the registered client on the next sign-in", async () => {
    await h.signIn();
    await h.fetchApp("/api/signout", { method: "POST" });
    await h.signIn();
    expect(h.auth.registrations).toBe(1);
  });

  it("refuses a callback whose state does not match", async () => {
    const callback = await h.callbackUrl();
    callback.searchParams.set("state", "not-the-state-we-sent-not-the-state-we-sent");
    const res = await fetch(callback, { redirect: "manual" });
    expect(res.status).toBe(200);
    expect(await landing(res)).toBe("/?signin_error=state_mismatch");
    expect(h.auth.tokenRequests).toHaveLength(0);
    const session = (await (await h.fetchApp("/api/session")).json()) as { signedIn: boolean };
    expect(session.signedIn).toBe(false);
  });

  it("refuses a callback with no state", async () => {
    const callback = await h.callbackUrl();
    callback.searchParams.delete("state");
    const res = await fetch(callback, { redirect: "manual" });
    expect(await landing(res)).toBe("/?signin_error=state_mismatch");
    expect(h.auth.tokenRequests).toHaveLength(0);
  });

  it("refuses a tampered code and stays signed out", async () => {
    const callback = await h.callbackUrl();
    callback.searchParams.set("code", "tampered-code");
    const res = await fetch(callback, { redirect: "manual" });
    expect(await landing(res)).toBe("/?signin_error=token_exchange_failed");
    const session = (await (await h.fetchApp("/api/session")).json()) as { signedIn: boolean };
    expect(session.signedIn).toBe(false);
  });

  it("refuses a replayed callback", async () => {
    const callback = await h.callbackUrl();
    const first = await fetch(callback, { redirect: "manual" });
    expect(await landing(first)).toBe("/");
    const second = await fetch(callback, { redirect: "manual" });
    expect(await landing(second)).toBe("/?signin_error=state_mismatch");
    expect(h.auth.tokenRequests).toHaveLength(1);
  });

  it("cancels pending sign-ins when the user signs out", async () => {
    const callback = await h.callbackUrl();
    await h.fetchApp("/api/signout", { method: "POST" });
    expect(await landing(await fetch(callback))).toBe("/?signin_error=state_mismatch");
    expect(h.auth.tokenRequests).toHaveLength(0);
  });

  it("passes a denial back as a known code only", async () => {
    const callback = await h.callbackUrl();
    callback.searchParams.delete("code");
    callback.searchParams.set("error", "access_denied");
    const denied = await fetch(callback, { redirect: "manual" });
    expect(await landing(denied)).toBe("/?signin_error=access_denied");

    const other = await h.callbackUrl();
    other.searchParams.delete("code");
    other.searchParams.set("error", "<script>alert(1)</script>");
    const odd = await fetch(other, { redirect: "manual" });
    expect(await landing(odd)).toBe("/?signin_error=authorization_failed");
    expect(h.auth.tokenRequests).toHaveLength(0);
  });

  it("lets a sign-in attempt expire after ten minutes", async () => {
    const callback = await h.callbackUrl();
    h.clock.now += 10 * 60_000 + 1;
    const res = await fetch(callback, { redirect: "manual" });
    expect(await landing(res)).toBe("/?signin_error=state_mismatch");
    expect(h.auth.tokenRequests).toHaveLength(0);
  });
});
