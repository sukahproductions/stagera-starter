import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parsePreparation } from "../../server/action-responses";
import { barrier, fixture } from "./fixture";

const action = "crew.assign";
const input = { slot_id: randomUUID(), crew_member_id: randomUUID() };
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

  it("rejects a non-UUID even when the input and reply agree", () => {
    const invalid = { ...input, slot_id: "not-a-slot" };
    const reply = { ...preview, target: { id: invalid.slot_id } };
    expect(parsePreparation(action, invalid, { data: { ...prepare.data, preview: reply } })).toBeNull();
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

const event = { name: "Gala", venue: "Park", start_date: "2027-05-10", end_date: "2027-05-11", client_id: randomUUID() };
const item = { id: randomUUID(), daily_rate: 49.95 };
const line = {
  description: "Microphone", item_type: "equipment", rate_type: "per_day", equipment_id: item.id,
  quantity: 1, factor: 2, unit_price: 10,
};
const quote = { title: "Gala", event_id: randomUUID(), client_id: event.client_id, line_items: [line] };
const amounts = { subtotal: 20, tax_rate: 5, tax_amount: 1, total_amount: 21 };
const priced = { ...quote, line_items: [{ ...line, subtotal: 20, line_multiplier: 1, sort_order: 0 }] };

const contracts = [
  {
    action, input, preview, status: 201,
    receipt: { candidate_id: randomUUID(), ...input, status: "confirmed" },
    invalidPreviews: [
      { target: { id: randomUUID() } }, { changes: { crew_member_id: randomUUID() } },
      { changes: { ...preview.changes, allow_conflicts: true } },
    ],
    invalidReceipts: [
      { candidate_id: "unknown" }, { slot_id: randomUUID() }, { crew_member_id: randomUUID() }, { status: "assigned" },
    ],
  },
  {
    action: "event.create", input: event, status: 201,
    preview: { summary: "Create event Gala", target: null, changes: event },
    receipt: { id: quote.event_id, ...event, start_date: "2027-05-10T00:00:00+00:00", end_date: "2027-05-11T00:00:00Z" },
    invalidPreviews: [
      { target: { id: randomUUID() } }, { changes: { ...event, name: "Other" } },
      { changes: { ...event, end_date: "2027-05-12" } }, { changes: { ...event, client_id: randomUUID() } },
    ],
    invalidReceipts: [
      { id: null }, { id: "unknown" }, { name: "Other" }, { venue: "Other" }, { client_id: randomUUID() },
      { start_date: "2027-05-12" }, { end_date: "2027-05-12" },
    ],
  },
  {
    action: "equipment.update", input: item, status: 200,
    preview: { summary: "Update microphone", target: { id: item.id }, changes: { daily_rate: item.daily_rate } },
    receipt: { ...item, name: "Microphone" },
    invalidPreviews: [
      { target: { id: randomUUID() } }, { changes: { daily_rate: 50 } }, { changes: { daily_rate: item.daily_rate, name: "Other" } },
    ],
    invalidReceipts: [{ id: randomUUID() }, { daily_rate: "49.95" }, { daily_rate: 50 }],
  },
  {
    action: "quote.create", input: quote, status: 201,
    preview: {
      summary: "Create draft quote Gala", target: null, changes: priced, amounts,
      status_transition: { from: null, to: "draft" },
    },
    receipt: {
      id: randomUUID(), quote_number: "Q-100", title: quote.title, status: "draft",
      subtotal: 20, tax_amount: 1, total_amount: 21, updated_at: "2027-05-01T00:00:00Z",
    },
    invalidPreviews: [
      { amounts: { ...amounts, total_amount: "21" } }, { amounts: { ...amounts, tax_rate: null } },
      { status_transition: { from: null, to: "sent" } }, { status_transition: { from: "sent", to: "draft" } },
      { changes: { ...priced, title: "Other" } }, { changes: { ...priced, event_id: randomUUID() } },
      { changes: { ...priced, client_id: randomUUID() } }, { changes: { ...priced, line_items: [] } },
      { changes: { ...priced, line_items: [{ ...line, equipment_id: randomUUID() }] } },
      { changes: { ...priced, line_items: [{ ...line, quantity: 2, unit_price: 5 }] } },
    ],
    invalidReceipts: [
      { id: "unknown" }, { quote_number: null }, { title: "Other" }, { status: "sent" },
      { subtotal: 20.01 }, { tax_amount: 0 }, { total_amount: 21.01 }, { total_amount: "21" },
      { tax_rate: 9 }, { event_id: randomUUID() }, { client_id: randomUUID() },
      { line_items: [{ ...line, equipment_id: randomUUID() }] },
    ],
  },
];

// Sabotage: remove the saved total comparison or either crew ID comparison.
// The changed receipt must then incorrectly return success instead of 504.
for (const contract of contracts) {
  const { action, input, preview, receipt, status } = contract;
  it("matches " + action + " confirmations and receipts to the prepared change", async ({ onTestFinished }) => {
    let proposal: object = preview;
    let result: object = receipt;
    let code = status;
    const h = await fixture({ api: (path) => path.endsWith("/prepare")
      ? Response.json({ data: { ...prepare.data, action, preview: proposal } }, { status: 201 })
      : Response.json({ data: result }, { status: code }) });
    onTestFinished(h.close);
    await h.login();
    const propose = () => h.request("/api/actions/prepare", "", "POST", { action, input });
    for (const patch of contract.invalidPreviews) {
      proposal = { ...preview, ...patch };
      const res = await propose();
      expect(res.status, JSON.stringify(patch)).toBe(502);
      expect(await res.json()).toMatchObject({ error: { code: "invalid_preview" } });
    }
    proposal = preview;
    const executeOnce = async () => {
      const res = await propose();
      expect(res.status).toBe(201);
      const { prepared_id } = await res.json() as { prepared_id: string };
      const execute = () => h.request("/api/actions/execute", "", "POST", { prepared_id });
      const first = await execute();
      expect((await execute()).status).toBe(409);
      return first;
    };
    expect((await executeOnce()).status).toBe(status);
    const malformed = [
      { unrelated: true }, ...contract.invalidReceipts.map((patch) => ({ ...receipt, ...patch })),
    ];
    for (result of malformed) {
      const res = await executeOnce();
      expect(res.status, JSON.stringify(result)).toBe(504);
      expect(await res.json()).toMatchObject({ error: { code: "outcome_unknown" } });
    }
    result = receipt;
    code = 202;
    expect((await executeOnce()).status).toBe(504);
    expect(h.calls.filter((path) => path.endsWith("/execute"))).toHaveLength(malformed.length + 2);
  });
}
