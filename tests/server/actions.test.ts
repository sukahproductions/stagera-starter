// Sabotage for this group: in server/actions.ts stop deleting a prepared
// change when it is executed. "executes a prepared change once" goes red.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startHarness, type Harness } from "../fakes/harness";

const SLOT = "8f7c2c1e-1111-4a2b-9c3d-000000000001";
const CREW = "8f7c2c1e-2222-4a2b-9c3d-000000000002";
const json = { "Content-Type": "application/json" };

let h: Harness;

beforeEach(async () => {
  h = await startHarness();
  await h.signIn();
});

afterEach(async () => {
  await h.close();
});

async function prepare(): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await h.fetchApp("/api/actions/prepare", {
    method: "POST",
    headers: json,
    body: JSON.stringify({ action: "crew.assign", input: { slot_id: SLOT, crew_member_id: CREW } }),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

function execute(body: unknown): Promise<Response> {
  return h.fetchApp("/api/actions/execute", { method: "POST", headers: json, body: JSON.stringify(body) });
}

describe("prepare and execute", () => {
  it("prepares through Stagera and returns the summary without the confirmation", async () => {
    const { status, body } = await prepare();
    expect(status).toBe(201);
    expect(Object.keys(body).sort()).toEqual(["action", "expires_at", "prepared_id", "preview"]);
    expect((body.preview as { summary: string }).summary).toBe("Assign Pat to A1 on Fake Gala");
    const upstream = h.api.requests.at(-1);
    expect(upstream?.path).toBe("/functions/v1/api/v2/actions/crew/assign/prepare");
    expect(JSON.parse(upstream?.body ?? "{}")).toEqual({ slot_id: SLOT, crew_member_id: CREW });
    expect(h.api.executed).toHaveLength(0);
  });

  it("refuses an action that is not in Stagera's list", async () => {
    const before = h.api.requests.length;
    const res = await h.fetchApp("/api/actions/prepare", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ action: "../../events", input: {} }),
    });
    expect(res.status).toBe(404);
    expect(h.api.requests.length).toBe(before);
  });

  it("executes a prepared change once, with the confirmation Stagera issued", async () => {
    const { body } = await prepare();
    const first = await execute({ prepared_id: body.prepared_id });
    expect(first.status).toBe(201);
    expect(await first.json()).toMatchObject({
      data: { candidate_id: expect.any(String), slot_id: SLOT, crew_member_id: CREW, status: "confirmed" },
    });
    expect(h.api.executed).toHaveLength(1);
    const sent = h.api.executed[0];
    expect(h.api.confirmations.has(sent?.token ?? "")).toBe(true);
    expect(sent?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(sent?.body ?? "{}")).toEqual({ slot_id: SLOT, crew_member_id: CREW });

    const again = await execute({ prepared_id: body.prepared_id });
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: { code: string } }).error.code).toBe("not_prepared");
    expect(h.api.executed).toHaveLength(1);
  });

  it("refuses to execute anything that was not prepared here", async () => {
    const res = await execute({ prepared_id: "made-up" });
    expect(res.status).toBe(409);
    const executeCalls = h.api.requests.filter((r) => r.path.endsWith("/execute"));
    expect(executeCalls).toHaveLength(0);
  });

  it("refuses to change the input between prepare and execute", async () => {
    const { body } = await prepare();
    const res = await execute({ prepared_id: body.prepared_id, input: { slot_id: SLOT, crew_member_id: SLOT } });
    expect(res.status).toBe(400);
    expect(h.api.executed).toHaveLength(0);
  });

  it("refuses an expired prepare", async () => {
    const { body } = await prepare();
    h.clock.now += 5 * 60_000 + 1;
    const res = await execute({ prepared_id: body.prepared_id });
    expect(res.status).toBe(410);
    expect(h.api.executed).toHaveLength(0);
  });
});

// Sabotage for the allowlist group: in server/app.ts skip the allowlist check
// (actionEnabled returns true). "refuses an action that is not on the
// allowlist" and "checks the allowlist again at execute" go red.
describe("the action allowlist", () => {
  it("advertises only enabled catalog entries and follows changes to the file", async () => {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(h.allowlistPath, JSON.stringify(["crew.assign", "unknown.name", "crew.assign"]));
    expect(await (await h.fetchApp("/api/session")).json()).toMatchObject({ enabledActions: ["crew.assign"] });
    writeFileSync(h.allowlistPath, "{");
    expect(await (await h.fetchApp("/api/session")).json()).toMatchObject({ enabledActions: [] });
  });

  it("invalidates pending confirmations when the local account is replaced", async () => {
    const { body } = await prepare();
    await h.signIn();
    expect((await execute({ prepared_id: body.prepared_id })).status).toBe(409);
    expect(h.api.executed).toHaveLength(0);
  });

  it("ships with only crew.assign enabled", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const committed = JSON.parse(readFileSync(resolve(__dirname, "../../stagera.actions.json"), "utf8")) as unknown;
    expect(committed).toEqual(["crew.assign"]);
  });

  it("refuses an action that is not on the allowlist", async () => {
    const before = h.api.requests.length;
    const res = await h.fetchApp("/api/actions/prepare", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ action: "invoice.send", input: { id: SLOT } }),
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("action_not_enabled");
    expect(body.error.message).toContain("stagera.actions.json");
    expect(body.error.message).toMatch(/owner/);
    expect(h.api.requests.length).toBe(before);
  });

  it("checks the allowlist again at execute", async () => {
    const { writeFileSync } = await import("node:fs");
    const { body } = await prepare();
    writeFileSync(h.allowlistPath, "[]");
    const res = await execute({ prepared_id: body.prepared_id });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("action_not_enabled");
    expect(h.api.executed).toHaveLength(0);
  });

  it("treats a broken allowlist file as empty", async () => {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(h.allowlistPath, "{not json");
    const { status } = await prepare();
    expect(status).toBe(403);
  });
});

// Sabotage for this group: in server/app.ts stop clearing the prepared store on
// sign-out. "sign-out forgets prepared changes" goes red.
describe("sign-out and limits", () => {
  it("sign-out forgets prepared changes", async () => {
    const { body } = await prepare();
    await h.fetchApp("/api/signout", { method: "POST" });
    await h.signIn();
    const res = await execute({ prepared_id: body.prepared_id });
    expect(res.status).toBe(409);
    expect(h.api.executed).toHaveLength(0);
  });
});
