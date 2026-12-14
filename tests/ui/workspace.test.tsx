// @vitest-environment jsdom
// Sabotage: allow hosted users without admin_data to read slots, skip the cursor
// cycle check, or treat a rejected sign-out as success. Each must fail below.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { App } from "../../src/App";
import { copy } from "../../src/copy";
import { readAllPages } from "../../src/lib/api";
import { reservationDay } from "../../src/lib/dates";
import { installFakeApi, type FakeBrowserApi } from "../fakes/fake-browser-api";
import { emptyPage, eventDetail, EVENT_ID, slotsForEvent } from "../fakes/fixtures";

let api: FakeBrowserApi;
const list = { ...emptyPage, data: [eventDetail.data] };
const hosted = { signedIn: true, mode: "hosted", enabledActions: ["crew.assign", "event.create"] };
const lead = {
  user_id: "example-lead", organization_id: "example-shop", role: "crew_lead", tier: 2,
  capability_groups: ["jobs", "inventory"], scopes: ["events:read", "equipment:read"], sees_prices: false,
};

afterEach(() => {
  api?.restore();
  cleanup();
  window.history.replaceState(null, "", "/");
});

it("shows only the identity for a crew member without any page permissions", async () => {
  api = installFakeApi({
    "GET /api/session": { body: hosted },
    "GET /api/stagera/me": { body: { data: { ...lead, role: "crew", tier: 1, scopes: [], capability_groups: [] } } },
  });
  render(<App />);
  await screen.findByText(copy.access.noPages);
  expect(api.calls.map((call) => call.url.pathname)).toEqual(["/api/session", "/api/stagera/me"]);
  expect(screen.queryByRole("navigation")).toBeNull();
});

it("allows a lead to check availability without opening job detail or prices", async () => {
  api = installFakeApi({
    "GET /api/session": { body: hosted },
    "GET /api/stagera/me": { body: { data: lead } },
    "GET /api/stagera/events": { body: list },
  });
  render(<App />);
  await screen.findByText("Harbor Gala");
  expect(screen.getByRole("link", { name: copy.jobs.availability }).getAttribute("href")).toBe(`/inventory?event_id=${EVENT_ID}`);
  expect(screen.queryByRole("link", { name: "Harbor Gala" })).toBeNull();
  expect(screen.queryByText(copy.topBar.quotes)).toBeNull();
  expect(screen.queryByText(copy.jobs.create)).toBeNull();
  expect(api.calls.map((call) => call.url.pathname)).toEqual(["/api/session", "/api/stagera/me", "/api/stagera/events"]);
});

it("keeps a hosted operator's schedule if inventory is refused and never asks for expanded relations", async () => {
  window.history.replaceState(null, "", `/jobs/${EVENT_ID}`);
  api = installFakeApi({
    "GET /api/session": { body: hosted },
    "GET /api/stagera/me": { body: { data: {
      ...lead, role: "operator", tier: 3, scopes: [...lead.scopes, "equipment_reservations:read"], sees_prices: true,
    } } },
    [`GET /api/stagera/events/${EVENT_ID}`]: { body: eventDetail },
    "GET /api/stagera/equipment_reservations": { status: 403, body: { error: { code: "forbidden" } } },
  });
  render(<App />);
  await screen.findByText(copy.errors.forbidden);
  expect(screen.getByText(copy.job.schedule)).toBeTruthy();
  expect(screen.queryByText(copy.job.assign)).toBeNull();
  expect(api.calls.some((call) => call.url.searchParams.has("expand"))).toBe(false);
  expect(api.callsTo("GET", "/api/stagera/shift_role_slots")).toHaveLength(0);
});

it("links hosted readers to saved quotes without offering to start a quote", async () => {
  api = installFakeApi({
    "GET /api/session": { body: hosted },
    "GET /api/stagera/me": { body: { data: {
      ...lead, role: "operator", tier: 3, scopes: [...lead.scopes, "quotes:read"], sees_prices: true,
    } } },
    "GET /api/stagera/events": { body: list },
    [`GET /api/stagera/events/${EVENT_ID}`]: { body: eventDetail },
    "GET /api/stagera/quotes": { body: { ...emptyPage, data: [{ id: "q1", event_id: EVENT_ID, title: "Sound rental" }] } },
  });
  render(<App />);
  const job = await screen.findByRole("link", { name: "Harbor Gala" });
  const builder = () => screen.queryByRole("link", { name: copy.jobs.openFor("Harbor Gala") });
  expect(builder()).toBeNull();
  fireEvent.click(job);
  const saved = await screen.findByRole("link", { name: "Sound rental" });
  expect(saved.getAttribute("href")).toBe("/quotes?quote_id=q1");
  expect(builder()).toBeNull();
});

it("discards the workspace on session change without retrying or signing out the replacement session", async () => {
  window.history.replaceState(null, "", `/jobs/${EVENT_ID}`);
  api = installFakeApi({
    "GET /api/session": { body: hosted },
    "GET /api/stagera/me": { body: { data: {
      ...lead, role: "operator", tier: 3, scopes: [...lead.scopes, "quotes:read"], sees_prices: true,
    } } },
    [`GET /api/stagera/events/${EVENT_ID}`]: { body: eventDetail },
    "GET /api/stagera/quotes": { status: 503, body: {} },
  });
  render(<App />);
  await screen.findByText(copy.states.retry);
  expect(screen.getByText("Harbor Gala")).toBeTruthy();
  api.set("GET /api/stagera/quotes", { status: 409, body: { error: { code: "session_changed" } } });
  fireEvent.click(screen.getByText(copy.states.retry));
  await screen.findByText(copy.errors.session_changed);
  expect(screen.queryByText("Harbor Gala")).toBeNull();
  expect(screen.queryByText(copy.states.retry)).toBeNull();
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.getByRole("link", { name: copy.access.reload }).getAttribute("href")).toBe("/");
  expect(api.callsTo("POST", "/api/signout")).toHaveLength(0);
  expect(api.callsTo("GET", "/api/stagera/quotes")).toHaveLength(2);
});

it("shows failed sign-out, hides private data and retries before showing hosted sign-in", async () => {
  api = installFakeApi({
    "GET /api/session": { body: hosted },
    "GET /api/stagera/me": { body: { data: lead } },
    "GET /api/stagera/events": { body: list },
    "POST /api/signout": { status: 503, body: {} },
  });
  render(<App />);
  await screen.findByText("Harbor Gala");
  fireEvent.click(screen.getByText(copy.topBar.signOut));
  await screen.findByText(copy.errors.signout_failed);
  expect(screen.queryByText("Harbor Gala")).toBeNull();
  expect(screen.queryByText(copy.signIn.hostedBody)).toBeNull();
  api.set("POST /api/signout", { body: { signedIn: false } });
  fireEvent.click(screen.getByText(copy.access.retry));
  await screen.findByText(copy.signIn.hostedBody);
  expect(screen.queryByText(copy.signIn.body)).toBeNull();
});

it("recovers a failed crew lookup and opens a fresh picker after cancellation", async () => {
  window.history.replaceState(null, "", `/jobs/${EVENT_ID}`);
  api = installFakeApi({
    "GET /api/session": { body: { signedIn: true, mode: "live", enabledActions: ["crew.assign"] } },
    [`GET /api/stagera/events/${EVENT_ID}`]: { body: eventDetail },
    "GET /api/stagera/shift_role_slots": { body: slotsForEvent },
    "GET /api/stagera/equipment_reservations": { body: emptyPage },
    "GET /api/stagera/quotes": { body: emptyPage },
    "GET /api/stagera/crew_members": { status: 503, body: {} },
    "POST /api/actions/prepare": "pending",
  });
  render(<App />);
  fireEvent.click(await screen.findByText(copy.job.assign));
  await screen.findByText(copy.states.retry);
  api.set("GET /api/stagera/crew_members", { body: { ...emptyPage, data: [{ id: "person", first_name: "Alex", last_name: "Test", is_active: true }] } });
  fireEvent.click(screen.getByText(copy.states.retry));
  fireEvent.change(await screen.findByRole("combobox"), { target: { value: "person" } });
  fireEvent.click(screen.getByText(copy.job.review));
  fireEvent.click(screen.getByText(copy.job.cancel));
  fireEvent.click(screen.getByText(copy.job.assign));
  expect((await screen.findByRole<HTMLSelectElement>("combobox")).value).toBe("");
  expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(0);
});

it("shows the linked client and saved quotes for this job only, with access to older pages", async () => {
  window.history.replaceState(null, "", `/jobs/${EVENT_ID}`);
  api = installFakeApi({
    "GET /api/session": { body: { signedIn: true, mode: "fake" } },
    [`GET /api/stagera/events/${EVENT_ID}`]: { body: { data: { ...eventDetail.data, client_id: "client-a" } } },
    "GET /api/stagera/clients/client-a": { body: { data: { name: "Bridge Events" } } },
    "GET /api/stagera/shift_role_slots": { body: slotsForEvent },
    "GET /api/stagera/equipment_reservations": { body: emptyPage },
    "GET /api/stagera/quotes": (url) => url.searchParams.get("cursor") === "older"
      ? { body: { ...emptyPage, data: [{ id: "quote-b", event_id: EVENT_ID, title: "Sound rental" }] } }
      : { body: { data: [{ id: "quote-a", event_id: "another", title: "Other quote" }], pagination: { has_more: true, next_cursor: "older" } } },
  });
  render(<App />);
  await screen.findByText("Bridge Events");
  await screen.findByText(copy.job.unmatchedQuotes);
  expect(screen.queryByText("Other quote")).toBeNull();
  fireEvent.click(screen.getByText(copy.list.next));
  const link = await screen.findByRole("link", { name: "Sound rental" });
  expect(link.getAttribute("href")).toBe("/quotes?quote_id=quote-b");
});

it("starts in an empty shop, confirms a new job once and links to its quote", async () => {
  const input = { name: "Harbor Gala", venue: "Pier 4", start_date: "2027-02-01", end_date: "2027-02-02" };
  api = installFakeApi({
    "GET /api/session": { body: { signedIn: true, mode: "fake", enabledActions: ["event.create"] } },
    "GET /api/stagera/events": { body: emptyPage },
    "GET /api/stagera/clients": { body: emptyPage },
    "POST /api/actions/prepare": { status: 201, body: {
      prepared_id: "new-job", action: "event.create", expires_at: new Date(Date.now() + 300_000).toISOString(),
      preview: { summary: "Create Harbor Gala", changes: input, warnings: [] },
    } },
    "POST /api/actions/execute": { status: 201, body: { data: eventDetail.data } },
  });
  render(<App />);
  await screen.findByText(copy.jobs.empty);
  fireEvent.click(screen.getByText(copy.jobs.create));
  for (const [label, value] of [[copy.jobs.name, input.name], [copy.jobs.venue, input.venue],
    [copy.jobs.start, input.start_date], [copy.jobs.end, input.end_date]] as const) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByText(copy.jobs.preview));
  await screen.findByText("Create Harbor Gala");
  expect(JSON.parse(api.callsTo("POST", "/api/actions/prepare")[0]?.body ?? "{}")).toEqual({ action: "event.create", input });
  expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(0);
  api.set("GET /api/stagera/events", { body: list });
  fireEvent.click(screen.getByText(copy.confirm.yes));
  const link = await screen.findByRole("link", { name: copy.jobs.openFor(input.name) });
  expect(link.getAttribute("href")).toBe(`/quotes?event_id=${EVENT_ID}`);
  expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(1);
});

it("reads page eleven and rejects truncated and cyclic lists", async () => {
  const load = async (cursor = "0") => {
    const n = Number(cursor);
    return { data: [n], pagination: { has_more: n < 10, next_cursor: n < 10 ? String(n + 1) : null } };
  };
  expect(await readAllPages(load)).toHaveLength(11);
  await expect(readAllPages(load, 2)).rejects.toMatchObject({ code: "result_too_large" });
  await expect(readAllPages(() => load())).rejects.toMatchObject({ code: "invalid_page" });
});

it("interprets timestamps in the shop zone and leaves dates alone", () => {
  expect(reservationDay("2026-11-28T02:00:00Z", "America/Chicago")).toBe("2026-11-27");
  expect(reservationDay("2026-11-28", "America/Chicago")).toBe("2026-11-28");
});
