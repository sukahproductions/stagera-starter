// Exercise the demo through the same confirmation routes as the pages.
import { afterAll, beforeAll, expect, it } from "vitest";
import { startFakeMode, type FakeMode } from "../../server/fake-mode";
import { FAKE_CREW, FAKE_EVENT_TODAY, FAKE_EVENT_TOMORROW, FAKE_OPEN_SLOT } from "../fakes/fake-shop";
import { STARTER_HEADER, cookieFor } from "../fakes/harness";
import { createShop, type FakeShop } from "../fakes/shop-data";

let demo: FakeMode;
let cookie: string;
beforeAll(async () => {
  demo = await startFakeMode({ port: 0, pages: "none" });
  cookie = await cookieFor(demo.app);
});
afterAll(async () => { await demo.close(); });

function send(path: string, body?: unknown) {
  return fetch(demo.app.url + "/api" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...STARTER_HEADER, Cookie: cookie, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function read<T>(path: string): Promise<T> {
  const res = await send("/stagera" + path);
  expect(res.status).toBe(200);
  return (await res.json() as { data: T }).data;
}

async function prepare(action: string, input: object) {
  const res = await send("/actions/prepare", { action, input });
  expect(res.status).toBe(201);
  return await res.json() as { prepared_id: string; preview: unknown };
}

const execute = (prepared_id: string) => send("/actions/execute", { prepared_id });

it("advertises demo actions and returns the same clients and equipment across related reads", async () => {
  expect(await (await send("/session")).json()).toMatchObject({
    mode: "fake", enabledActions: ["crew.assign", "quote.create", "equipment.update", "event.create"],
  });
  const [client] = await read<FakeShop["clients"]>("/clients?search=riverside");
  expect(client?.name).toBe("Riverside Arts Foundation");
  expect(await read("/client_contacts?client_id=" + client?.id)).toMatchObject([{ client_id: client?.id, is_primary: true }]);
  const [list] = await read<FakeShop["pickLists"]>("/pick_lists?event_id=" + FAKE_EVENT_TODAY);
  const detail = await read<FakeShop["pickLists"][number]>("/pick_lists/" + list?.id + "?expand=equipment");
  expect(detail.status).toBe("draft");
  expect(detail.items[0]).toMatchObject({
    equipment: { name: "Wireless microphone" }, quantity: 8, picked_quantity: 0, loaded_quantity: 0,
  });
});

it("shows the competing job on the checkout and its pull sheet", async () => {
  const [gala, market, conference] = await read<FakeShop["events"]>("/events");
  expect([gala?.name, market?.name, conference?.name]).toEqual(["Riverside Gala", "Winter Market", "Harbor Conference"]);
  const out = await read<FakeShop["reservations"]>("/equipment_reservations?status=checked_out");
  expect(out.every((row) => row.event_id === conference?.id)).toBe(true);
  expect(out[0]).toMatchObject({ equipment: { name: "Wireless microphone" }, quantity: 6 });
  const [list] = await read<FakeShop["pickLists"]>("/pick_lists?event_id=" + conference?.id);
  expect(list?.status).toBe("checked_out");
  expect(list?.items[0]).toMatchObject({ equipment_id: out[0]?.equipment_id, quantity: 6, loaded_quantity: 6 });
  expect(await read("/equipment_reservations?event_id=" + gala?.id)).toEqual([]);
});

it("preserves local call times through both Chicago clock changes", () => {
  for (const [day, expected] of [
    ["2026-03-08", "2026-03-08T13:00:00.000Z"],
    ["2026-11-01", "2026-11-01T14:00:00.000Z"],
  ] as const) {
    const shop = createShop(new Date(day + "T12:00:00Z"));
    expect(shop.slots[0]?.call_time).toBe(expected);
    expect(shop.events[0]?.end_date).toBe(shop.tomorrow);
  }
  expect(createShop(new Date("2026-12-13T04:00:00Z")).today).toBe("2026-12-12");
});

it("previews and commits the chosen person to the selected slot exactly once", async () => {
  const slots = () => read<FakeShop["slots"]>("/shift_role_slots?event_id=" + FAKE_EVENT_TODAY);
  const assignment = await prepare("crew.assign", { slot_id: FAKE_OPEN_SLOT, crew_member_id: FAKE_CREW });
  expect(assignment.preview).toMatchObject({ summary: "Assign Jordan Example to Stagehand on Riverside Gala" });
  expect((await slots()).find((row) => row.id === FAKE_OPEN_SLOT)?.open_positions).toBe(1);
  const result = await execute(assignment.prepared_id);
  expect(result.status).toBe(201);
  expect((await execute(assignment.prepared_id)).status).toBe(409);
  const slot = (await slots()).find((row) => row.id === FAKE_OPEN_SLOT);
  expect(slot).toMatchObject({ is_open: false, open_positions: 0, filled_count: 2 });
  expect(slot?.candidates.at(-1)?.crew_member).toEqual({ id: FAKE_CREW, name: "Jordan Example" });
  expect(await result.json()).toMatchObject({
    data: {
      candidate_id: slot?.candidates.at(-1)?.candidate_id, slot_id: FAKE_OPEN_SLOT,
      crew_member_id: FAKE_CREW, status: "confirmed",
    },
  });
});

it("uses event dates for availability and stores a draft without reserving additional gear", async () => {
  const gala = await read<FakeShop["events"][number]>("/events/" + FAKE_EVENT_TODAY);
  const market = await read<FakeShop["events"][number]>("/events/" + FAKE_EVENT_TOMORROW);
  const stock = async (event: typeof gala) => {
    const query = "?start=" + event.load_in_date + "&end=" + event.load_out_date;
    return (await read<{ available_quantity: number }[]>("/equipment_availability" + query))[0];
  };
  expect(gala.starter_lines[0]).toMatchObject({ quantity: 8, factor: 2 });
  expect(await stock(gala)).toMatchObject({ available_quantity: 6, reserved_quantity: 6, held_quantity: 0 });
  expect(await stock(market)).toMatchObject({ available_quantity: 10 });
  const equipment = await read<FakeShop["equipment"]>("/equipment");
  const lines = gala.starter_lines.map((line) => ({
    ...line, description: equipment.find((item) => item.id === line.equipment_id)?.name,
    item_type: "equipment", rate_type: "per_day",
  }));
  for (const [quantity, total] of [[8, 2100], [6, 1920]] as const) {
    const request = {
      title: "Riverside Gala", event_id: gala.id, client_id: gala.client_id,
      line_items: lines.map((line, index) => index === 0 ? { ...line, quantity } : line),
    };
    expect((await prepare("quote.create", request)).preview).toMatchObject({ amounts: { total_amount: total } });
  }
  const input = {
    title: "Sample quote", event_id: gala.id, client_id: gala.client_id, notes: "Test",
    line_items: [{
      ...gala.starter_lines[0], description: "Wireless microphone", rate_type: "per_day", item_type: "equipment", unit_price: 49.95,
    }],
  };
  const draft = await prepare("quote.create", input);
  expect(draft.preview).toMatchObject({ changes: input, amounts: { total_amount: 799.2 }, status_transition: { to: "draft" } });
  expect(await read("/quotes")).toEqual([]);
  expect((await execute(draft.prepared_id)).status).toBe(201);
  const [row] = await read<FakeShop["quotes"]>("/quotes");
  expect(await read("/quotes/" + row?.id)).toMatchObject({ ...input, status: "draft", total_amount: 799.2 });
  expect(await stock(gala)).toMatchObject({ available_quantity: 6, reserved_quantity: 6, held_quantity: 0 });
  expect(await read("/equipment_reservations?event_id=" + gala.id)).toEqual([]);
});

it("creates a job, changes a rate after confirmation, and resets on a new run", async ({ onTestFinished }) => {
  const job = { name: "Concert", venue: "Town Hall", start_date: "2027-02-14", end_date: "2027-02-15" };
  const create = await prepare("event.create", job);
  expect((await execute(create.prepared_id)).status).toBe(201);
  expect(await read("/events")).toContainEqual(expect.objectContaining(job));
  const [mic] = await read<FakeShop["equipment"]>("/equipment");
  const change = await prepare("equipment.update", { id: mic?.id, daily_rate: 49.95 });
  expect(await read("/equipment/" + mic?.id)).toMatchObject({ daily_rate: 45 });
  expect((await execute(change.prepared_id)).status).toBe(200);
  expect(await read("/equipment/" + mic?.id)).toMatchObject({ daily_rate: 49.95 });

  const fresh = await startFakeMode({ port: 0, pages: "none" });
  onTestFinished(fresh.close);
  const headers = { ...STARTER_HEADER, Cookie: await cookieFor(fresh.app) };
  const reset = await fetch(fresh.app.url + "/api/stagera/equipment/" + mic?.id, { headers });
  expect(await reset.json()).toMatchObject({ data: { daily_rate: 45 } });
});
