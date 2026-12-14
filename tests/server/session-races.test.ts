import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { landing } from "../fakes/harness";
import { barrier, fixture } from "./fixture";

describe.each([false, true])("session changes with hosted=%s", (hosted) => {
  it("logout wins when a refresh is in flight", async ({ onTestFinished }) => {
    const started = barrier();
    const proceed = barrier();
    const h = await fixture({ hosted, beforeToken: async (grant) => {
      if (grant === "refresh_token") {
        started.release();
        await proceed.wait;
      }
    } });
    onTestFinished(h.close);
    const cookie = await h.login();
    h.clock.now += 3_590_000;
    const read = h.request("/api/stagera/me", cookie);
    await started.wait;
    await h.request("/api/signout", cookie, "POST");
    proceed.release();
    expect((await read).status).toBe(401);
    expect(await (await h.request("/api/session", cookie)).json()).toMatchObject({ signedIn: false });
    expect(h.calls).toHaveLength(0);
    expect(existsSync(join(h.stateDir, "session.json"))).toBe(false);
  });

  it("cancels an OAuth callback still exchanging its code when logout completes", async ({ onTestFinished }) => {
    const started = barrier();
    const proceed = barrier();
    const h = await fixture({ hosted, beforeToken: async () => {
      started.release();
      await proceed.wait;
    } });
    onTestFinished(h.close);
    const grant = await h.begin();
    const callback = grant.finish();
    await started.wait;
    await h.request("/api/signout", grant.cookies, "POST");
    proceed.release();
    expect(await landing(await callback)).toBe("/?signin_error=state_mismatch");
    expect(existsSync(join(h.stateDir, "session.json"))).toBe(false);
  });
});

it("a delayed revocation cannot sign out the next local user", async ({ onTestFinished }) => {
  const started = barrier();
  const proceed = barrier();
  const h = await fixture({ api: async () => {
    started.release();
    await proceed.wait;
    return Response.json({ error: { code: "mcp_access_revoked" } }, { status: 401 });
  } });
  onTestFinished(h.close);
  await h.login();
  const read = h.request("/api/stagera/me");
  await started.wait;
  await h.login();
  proceed.release();
  expect((await read).status).toBe(409);
  expect(await (await h.request("/api/session")).json()).toMatchObject({ signedIn: true });
});
