// @vitest-environment jsdom
// Break the factor in lineCents, or expose /equipment without price access.
// The two-day subtotal and hosted endpoint assertions should fail respectively.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { copy } from "../../src/copy";
import { DraftProvider } from "../../src/features/DraftProvider";
import { InventoryPage } from "../../src/features/InventoryPage";
import { QuotesPage } from "../../src/features/QuotesPage";
import { navigate, useLocation } from "../../src/lib/router";
import { ShopProvider, type ShopInfo } from "../../src/lib/shop";
import { installFakeApi, type FakeBrowserApi } from "../fakes/fake-browser-api";

let api: FakeBrowserApi;
const shop: ShopInfo = {
  mode: "fake", name: "Sample shop", timezone: "UTC", now: () => new Date("2026-12-18T12:00:00Z"),
  enabledActions: ["quote.create", "equipment.update"],
};
const quote = { id: "q1", quote_number: "Q-41", title: "Gala", status: "draft", subtotal: 480, total_amount: 480, tax_amount: 0 };
const page = (data: unknown[]) => ({ body: { data, pagination: { next_cursor: null, has_more: false } } });
const select = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const preview = (changes: object) => ({
  prepared_id: "p1", action: "quote.create", expires_at: "2099-01-01T00:00:00Z",
  preview: {
    summary: "Create a draft for Gala", changes,
    amounts: { subtotal: 480, total_amount: 480, tax_amount: 0, tax_rate: 0 },
    status_transition: { from: null, to: "draft" }, irreversible_effects: ["Creates an audit record."],
    recipients: [], warnings: [],
  },
});

beforeEach(() => {
  api = installFakeApi({
    "GET /api/stagera/events": page([
      { id: "gala", name: "Gala", start_date: "2026-12-18", end_date: "2026-12-19", client_id: "client",
        starter_lines: [{ equipment_id: "mic", quantity: 8 }] },
      { id: "fair", name: "Fair", start_date: "2027-01-02" },
    ]),
    "GET /api/stagera/equipment": page([{ id: "mic", name: "Wireless mic", daily_rate: 45 }]),
    "GET /api/stagera/equipment_categories": page([]),
    "GET /api/stagera/clients": page([{ id: "client", name: "Sample client" }]),
    "GET /api/stagera/equipment_availability": (url) => page([{
      equipment_id: "mic", name: "Wireless mic", available_quantity: url.searchParams.get("start") === "2027-01-02" ? 10 : 6,
    }]),
    "GET /api/stagera/quotes": page([quote]),
    "GET /api/stagera/quotes/q1": { body: { data: { ...quote, line_items: [] } } },
    "POST /api/actions/prepare": (_, init) => ({ status: 201, body: preview(JSON.parse(String(init.body)).input) }),
    "POST /api/actions/execute": { status: 201, body: { data: quote } },
  });
});

afterEach(() => {
  cleanup();
  api.restore();
  window.history.replaceState(null, "", "/");
});

function installDialogs() {
  // jsdom versions without native modal support still exercise the same controls.
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  }
}

function open(info = shop, page = <QuotesPage />) {
  installDialogs();
  render(<ShopProvider value={info}><DraftProvider>{page}</DraftProvider></ShopProvider>);
}

function HistoryWorkspace() {
  const { path } = useLocation();
  return <ShopProvider value={shop}><DraftProvider>
    {path === "/inventory" ? <InventoryPage /> : <QuotesPage />}
  </DraftProvider></ShopProvider>;
}

async function back() {
  await act(async () => {
    const arrived = new Promise<void>((resolve) => window.addEventListener("popstate", () => resolve(), { once: true }));
    window.history.back();
    await arrived;
  });
}

// Sabotage by skipping onStart in ReviewButton. The job becomes editable
// again and Inventory offers Add to quote while the original save is pending.
it.each([201, 409, 504])("locks one draft across history navigation until execute returns %i", async (status) => {
  installDialogs();
  window.history.replaceState(null, "", "/quotes?event_id=gala");
  if (status !== 201) {
    const code = status === 504 ? "outcome_unknown" : "quote_locked";
    api.set("POST /api/actions/execute", { status, body: { error: { code, message: "Quote locked" } } });
  }
  let release!: () => void;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  const fake = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const response = await fake(input, init);
    if (String(input) === "/api/actions/execute") await hold;
    return response;
  };
  render(<HistoryWorkspace />);
  await screen.findByText("Use 6");
  select("Notes", "Original job");
  click("Review draft");
  fireEvent.click(await screen.findByText("Save draft"));
  await screen.findByText("Saving draft");
  act(() => navigate("/quotes?event_id=fair"));
  await screen.findByText(/10 available/);
  select("Notes", "Other job");
  act(() => navigate("/inventory?event_id=gala"));
  await screen.findByText("Wireless mic");
  expect(screen.queryByText("Add to quote")).toBeNull();
  await back();
  await screen.findByDisplayValue("Other job");
  await back();
  await screen.findByText("Saving draft");
  expect(screen.queryByLabelText("Notes")).toBeNull();
  expect(screen.queryByText("Review draft")).toBeNull();
  expect(screen.queryByText("Start another draft")).toBeNull();
  expect(api.callsTo("POST", "/api/actions/prepare")).toHaveLength(1);
  expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(1);
  await act(async () => { release(); });
  if (status === 201) await screen.findByText(/Q-41 saved/);
  else if (status === 504) await screen.findByText(/may have been saved/);
  else {
    await screen.findByText("Quote locked");
    expect(screen.getByDisplayValue("Original job")).toBeTruthy();
    expect(screen.getByText("Review draft")).toBeTruthy();
  }
  act(() => navigate("/quotes?event_id=fair"));
  expect(await screen.findByDisplayValue("Other job")).toBeTruthy();
  expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(1);
});

it("prices each billed day, preserves separate drafts and reviews exactly one create", async () => {
  open();
  await screen.findByText("Use 6");
  expect(screen.getAllByText("$720.00")).toHaveLength(3);
  click("Use 6");
  select("Wireless mic daily rate", "40");
  select("Notes", "Call at four");
  select("Switch job and rental window", "fair");
  await screen.findByText(/10 available/);
  expect(screen.queryByLabelText("Wireless mic quantity")).toBeNull();
  const fair = api.callsTo("GET", "/api/stagera/equipment_availability").at(-1);
  expect(fair?.url.searchParams.get("end")).toBe("2027-01-02");
  select("Switch job and rental window", "gala");
  await waitFor(() => expect(screen.getAllByText("$480.00")).toHaveLength(3));
  await waitFor(() => expect(screen.getByRole("button", { name: "Review draft" }).hasAttribute("disabled")).toBe(false));
  click("Review draft");
  await screen.findByText("Creates an audit record.");
  expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(0);
  const body = JSON.parse(api.callsTo("POST", "/api/actions/prepare")[0]?.body ?? "{}");
  expect(body).toEqual({ action: "quote.create", input: {
    title: "Gala", event_id: "gala", client_id: "client", notes: "Call at four",
    line_items: [{ description: "Wireless mic", item_type: "equipment", equipment_id: "mic", quantity: 6, factor: 2, rate_type: "per_day", unit_price: 40 }],
  } });
  click("Save draft");
  expect(await screen.findByText(/Q-41 saved/)).toBeTruthy();
  expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(1);
  expect(await screen.findByText(/Read only/)).toBeTruthy();
});

it("offers no second create until an uncertain result has been checked", async () => {
  api.set("POST /api/actions/execute", { status: 504, body: { error: { code: "outcome_unknown" } } });
  open();
  await screen.findByText("Use 6");
  click("Review draft");
  fireEvent.click(await screen.findByText("Save draft"));
  await screen.findByText(/may have been saved/);
  expect(screen.queryByText("Review draft")).toBeNull();
});

it("refuses an incomplete line even if the server supplied a total", async () => {
  api.set("POST /api/actions/prepare", { status: 201, body: preview({ line_items: [null] }) });
  open();
  await screen.findByText("Use 6");
  click("Review draft");
  await screen.findByText(copy.errors.invalid_preview);
  expect(screen.queryByText("Save draft")).toBeNull();
  expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(0);
});

it("opens a saved quote directly with no calls to the draft builder", async () => {
  window.history.replaceState(null, "", "/quotes?quote_id=q1");
  open();
  await screen.findByText(/Read only/);
  expect(screen.getByRole("link", { name: /All quotes/ }).getAttribute("href")).toBe("/quotes?view=saved");
  expect(api.calls.map((call) => call.url.pathname)).toEqual(["/api/stagera/quotes/q1"]);
});

it("uses availability alone for a hosted inventory user without prices", async () => {
  open({ ...shop, mode: "hosted", me: {
    user_id: "staff", organization_id: "company", role: "crew", tier: 1, sees_prices: false,
    scopes: ["equipment:read"], capability_groups: [],
  } }, <InventoryPage />);
  await screen.findByText("Wireless mic");
  expect(api.calls.map((call) => call.url.pathname)).toEqual(["/api/stagera/equipment_availability"]);
  expect(screen.queryByText("Edit rate")).toBeNull();
  expect(screen.queryByText("Add to quote")).toBeNull();
});

it("keeps hosted quotes read-only and gates price-bearing reads", async () => {
  open({ ...shop, mode: "hosted", me: null });
  expect(await screen.findByText(/cannot see quotes/)).toBeTruthy();
  expect(api.calls).toHaveLength(0);
  cleanup();
  open({ ...shop, mode: "hosted", me: {
    user_id: "staff", organization_id: "company", role: "staff", tier: 3, sees_prices: true,
    scopes: ["quotes:read"], capability_groups: [],
  } });
  fireEvent.click(await screen.findByText(/Q-41/));
  await screen.findByText(/Read only/);
  expect(api.calls.map((call) => call.url.pathname)).toEqual(["/api/stagera/quotes", "/api/stagera/quotes/q1"]);
});
