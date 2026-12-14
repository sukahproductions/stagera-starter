import { describe, expect, it } from "vitest";
import { parsePreparation, validExecution } from "../../server/action-responses";
import { barrier, fixture } from "./fixture";

const action = "crew.assign";
const input = { slot_id: "slot-1", crew_member_id: "crew-2" };
const preview = { summary: "Assign Jordan to Stagehand", target: { id: input.slot_id }, changes: { crew_member_id: input.crew_member_id } };
const prepare = { data: { action, confirmation_token: "fake-confirmation", expires_at: "2099-01-01T00:00:00Z", preview } };

describe("preparation", () => {
  it("rejects a missing, empty, or mismatched preview", async ({ onTestFinished }) => {
    let reply: unknown;
    const h = await fixture({ api: () => Response.json(reply, { status: 201 }) });
    onTestFinished(h.close);
    await h.login();
    for (const broken of [
      null, {}, { ...preview, summary: " " }, { ...preview, warnings: [5] },
      { ...preview, target: { id: "another-slot" } }, { ...preview, changes: { crew_member_id: "another-person" } },
    ]) {
      reply = { data: { ...prepare.data, preview: broken } };
      const res = await h.request("/api/actions/prepare", "", "POST", { action, input });
      expect(res.status).toBe(502);
      expect(await res.json()).toMatchObject({ error: { code: "invalid_preview" } });
    }
    expect(h.calls.every((path) => path.endsWith("/prepare"))).toBe(true);
  });

  it("discards a late preparation after an account change", async ({ onTestFinished }) => {
    const started = barrier();
    const proceed = barrier();
    const h = await fixture({ api: async () => {
      started.release();
      await proceed.wait;
      return Response.json(prepare, { status: 201 });
    } });
    onTestFinished(h.close);
    await h.login();
    const pending = h.request("/api/actions/prepare", "", "POST", { action, input });
    await started.wait;
    await h.login();
    proceed.release();
    expect((await pending).status).toBe(409);
  });

  it("requires numeric amounts and a transition to a new draft quote", () => {
    const quote = { title: "Gala", line_items: [{ quantity: 1, factor: 1, unit_price: 10 }] };
    const amounts = { subtotal: 10, tax_rate: 0, tax_amount: 0, total_amount: 10 };
    const draft = { summary: "Create draft quote", target: null, changes: quote, amounts, status_transition: { from: null, to: "draft" } };
    const parse = (value: unknown) => parsePreparation("quote.create", quote, { data: { ...prepare.data, action: "quote.create", preview: value } });
    expect(parse(draft)).not.toBeNull();
    expect(parse({ ...draft, amounts: { ...amounts, total_amount: "10" } })).toBeNull();
    expect(parse({ ...draft, status_transition: { from: null, to: "sent" } })).toBeNull();
    expect(validExecution("quote.create", { data: { id: "q", status: "draft", ...amounts } })).toBe(true);
    expect(validExecution("quote.create", { data: { id: "q", status: "sent", ...amounts } })).toBe(false);
  });
});

it("treats ambiguous executions as unknown and never retries", async ({ onTestFinished }) => {
  let answer: Response;
  const h = await fixture({ api: (path) => path.endsWith("/prepare") ? Response.json(prepare, { status: 201 }) : answer });
  onTestFinished(h.close);
  await h.login();
  const responses = [new Response("<html>"), Response.json({}), Response.json({ data: [] }), Response.json({ error: {} }, { status: 502 })];
  for (answer of responses) {
    const res = await h.request("/api/actions/prepare", "", "POST", { action, input });
    const { prepared_id } = await res.json() as { prepared_id: string };
    const execute = () => h.request("/api/actions/execute", "", "POST", { prepared_id });
    const first = await execute();
    expect(first.status).toBe(504);
    expect(await first.json()).toMatchObject({ error: { code: "outcome_unknown" } });
    expect((await execute()).status).toBe(409);
  }
  expect(h.calls.filter((path) => path.endsWith("/execute"))).toHaveLength(responses.length);
});
