// What happens when Stagera does not answer, or answers too much.
// Sabotage for this group: in server/auth.ts sign out on every refresh
// failure (treat any error as invalid_grant). "keeps the session when the
// token endpoint fails with 500" and "keeps the session on a network error"
// go red. Second sabotage: in server/app.ts report an execute network error
// as upstream_unavailable; "says an execute may have gone through" goes red.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startHarness, type Harness, type HarnessOptions } from "../fakes/harness";

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

async function expiredHarness(options: HarnessOptions): Promise<Harness> {
  const harness = await startHarness(options);
  await harness.signIn();
  const s = JSON.parse(readFileSync(join(harness.stateDir, "session.json"), "utf8")) as { expiresAt: number };
  harness.clock.now = s.expiresAt + 1_000;
  return harness;
}

async function code(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

describe("refresh failures", () => {
  it("signs out only on invalid_grant", async () => {
    h = await expiredHarness({ auth: { refreshFails: true } });
    const res = await h.fetchApp("/api/stagera/account_settings");
    expect(res.status).toBe(401);
    expect(await code(res)).toBe("signed_out");
    expect(existsSync(join(h.stateDir, "session.json"))).toBe(false);
  });

  it("keeps the session when the token endpoint fails with 500, then suggests reconnecting", async () => {
    h = await expiredHarness({ auth: { refreshStatus: 500 } });
    const codes: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await h.fetchApp("/api/stagera/account_settings");
      expect(res.status).toBe(503);
      codes.push(await code(res));
    }
    expect(codes).toEqual(["stagera_unavailable", "stagera_unavailable", "reconnect_suggested"]);
    expect(existsSync(join(h.stateDir, "session.json"))).toBe(true);
    const session = (await (await h.fetchApp("/api/session")).json()) as { signedIn: boolean; reconnect: boolean };
    expect(session).toMatchObject({ signedIn: true, reconnect: true });
  });

  it("keeps the session on a network error", async () => {
    h = await expiredHarness({ auth: { refreshDrop: true } });
    const res = await h.fetchApp("/api/stagera/account_settings");
    expect(res.status).toBe(503);
    expect(await code(res)).toBe("stagera_unavailable");
    expect(existsSync(join(h.stateDir, "session.json"))).toBe(true);
  });
});

describe("execute and size limits", () => {
  it("says an execute may have gone through when the connection drops", async () => {
    h = await startHarness({ api: { executeDrop: true } });
    await h.signIn();
    const prep = await h.fetchApp("/api/actions/prepare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "crew.assign",
        input: { slot_id: "8f7c2c1e-1111-4a2b-9c3d-000000000001", crew_member_id: "8f7c2c1e-2222-4a2b-9c3d-000000000002" },
      }),
    });
    const { prepared_id } = (await prep.json()) as { prepared_id: string };
    const res = await h.fetchApp("/api/actions/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prepared_id }),
    });
    expect(res.status).toBe(504);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("outcome_unknown");
    expect(body.error.message).toBe("This may have gone through. Check Stagera before trying again.");
  });

  it("refuses an upstream reply over the size cap", async () => {
    h = await startHarness({ api: { hugeBytes: 5_000 }, config: { maxUpstreamBytes: 2_000 } });
    await h.signIn();
    const res = await h.fetchApp("/api/stagera/huge");
    expect(res.status).toBe(502);
    expect(await code(res)).toBe("upstream_too_large");
  });

  it("gives up on a slow upstream after the time cap", async () => {
    h = await startHarness({ api: { executeDrop: false }, config: { upstreamTimeoutMs: 1 } });
    await h.signIn();
    const res = await h.fetchApp("/api/stagera/account_settings");
    expect([502, 504]).toContain(res.status);
  });
});

// Sabotage for this group: in server/app.ts retry an execute once after a
// lost answer. "sends an execute to Stagera exactly once" goes red.
describe("no silent retry", () => {
  it("sends an execute to Stagera exactly once when the answer is lost", async () => {
    h = await startHarness({ api: { executeDrop: true } });
    await h.signIn();
    const prep = await h.fetchApp("/api/actions/prepare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "crew.assign",
        input: { slot_id: "8f7c2c1e-1111-4a2b-9c3d-000000000001", crew_member_id: "8f7c2c1e-2222-4a2b-9c3d-000000000002" },
      }),
    });
    const { prepared_id } = (await prep.json()) as { prepared_id: string };
    const res = await h.fetchApp("/api/actions/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prepared_id }),
    });
    expect(res.status).toBe(504);
    expect(h.api.requests.filter((r) => r.path.endsWith("/execute"))).toHaveLength(1);
  });
});

// Sabotage for this group: in server/app.ts ignore mcp_access_revoked (refresh
// and retry instead). "signs out at once when Stagera says the connection was
// revoked" goes red.
describe("a revoked connection", () => {
  it("signs out at once when Stagera says the connection was revoked", async () => {
    h = await startHarness({ api: { revoked: true } });
    await h.signIn();
    const res = await h.fetchApp("/api/stagera/account_settings");
    expect(res.status).toBe(401);
    expect(await code(res)).toBe("signed_out");
    expect(h.auth.tokenRequests.filter((r) => r.get("grant_type") === "refresh_token")).toHaveLength(0);
    expect(existsSync(join(h.stateDir, "session.json"))).toBe(false);
  });
});
