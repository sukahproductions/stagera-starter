// @vitest-environment jsdom
// Sabotage for this group: in src/lib/useRead.ts treat an error reply as
// ready data (never set the error state). Every "shows an error" test goes red.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { copy } from "../../src/copy";
import { ShopProvider } from "../../src/lib/shop";
import { GearOutPage } from "../../src/pages/GearOutPage";
import { JobPage } from "../../src/pages/JobPage";
import { TodayPage } from "../../src/pages/TodayPage";
import { installFakeApi, SERVER_ERROR, type FakeBrowserApi } from "../fakes/fake-browser-api";
import {
  CREW_ID,
  crewMembers,
  emptyPage,
  emptySlotsForEvent,
  EVENT_ID,
  eventDetail,
  gearForEvent,
  gearOut,
  NOW,
  preparedAssign,
  SHOP,
  SLOT_OPEN_ID,
  slotsForEvent,
  slotsForToday,
} from "../fakes/fixtures";

let api: FakeBrowserApi | undefined;

afterEach(() => {
  cleanup();
  api?.restore();
  api = undefined;
});

function renderWithShop(page: ReactElement) {
  return render(
    <ShopProvider value={{ name: SHOP.name, timezone: SHOP.timezone, now: () => NOW, mode: "live", enabledActions: ["crew.assign"] }}>{page}</ShopProvider>,
  );
}

describe("Today", () => {
  it("shows loading", () => {
    api = installFakeApi({ "GET /api/stagera/shift_role_slots": "pending" });
    renderWithShop(<TodayPage />);
    expect(screen.getByText(copy.today.loading)).toBeTruthy();
  });

  it("asks for today and tomorrow in the shop's own time zone", async () => {
    api = installFakeApi({ "GET /api/stagera/shift_role_slots": { body: slotsForToday } });
    renderWithShop(<TodayPage />);
    await screen.findByText("Harbor Gala");
    const call = api.callsTo("GET", "/api/stagera/shift_role_slots")[0];
    expect(call?.url.searchParams.get("start_date")).toBe("2026-11-27");
    expect(call?.url.searchParams.get("end_date")).toBe("2026-11-28");
  });

  it("shows jobs with call times and crew under today and tomorrow", async () => {
    api = installFakeApi({ "GET /api/stagera/shift_role_slots": { body: slotsForToday } });
    renderWithShop(<TodayPage />);
    await screen.findByText("Harbor Gala");
    expect(screen.getByText(copy.today.todayHeading)).toBeTruthy();
    expect(screen.getByText(copy.today.tomorrowHeading)).toBeTruthy();
    expect(screen.getByText("Winter Market")).toBeTruthy();
    expect(await screen.findByText("Avery Lane")).toBeTruthy();
    expect(screen.getAllByText(/8:00 AM/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/10:30 AM/).length).toBeGreaterThan(0);
    expect(screen.getByText(copy.today.openSpots(2))).toBeTruthy();
  });

  it("shows empty", async () => {
    api = installFakeApi({
      "GET /api/stagera/shift_role_slots": { body: { ...slotsForToday, data: [], events: [] } },
    });
    renderWithShop(<TodayPage />);
    expect(await screen.findByText(copy.today.empty)).toBeTruthy();
  });

  it("shows an error and can try again", async () => {
    api = installFakeApi({ "GET /api/stagera/shift_role_slots": SERVER_ERROR });
    renderWithShop(<TodayPage />);
    expect(await screen.findByText(copy.states.errorTitle)).toBeTruthy();
    api.set("GET /api/stagera/shift_role_slots", { body: slotsForToday });
    fireEvent.click(screen.getByRole("button", { name: copy.states.retry }));
    expect(await screen.findByText("Harbor Gala")).toBeTruthy();
  });
});

describe("Job", () => {
  const ready = () => ({
    [`GET /api/stagera/events/${EVENT_ID}`]: { body: eventDetail },
    "GET /api/stagera/shift_role_slots": { body: slotsForEvent },
    "GET /api/stagera/equipment_reservations": { body: gearForEvent },
    "GET /api/stagera/quotes": { body: emptyPage },
  });

  it("shows loading", () => {
    api = installFakeApi({ [`GET /api/stagera/events/${EVENT_ID}`]: "pending" });
    renderWithShop(<JobPage id={EVENT_ID} />);
    expect(screen.getByText(copy.job.loading)).toBeTruthy();
  });

  it("shows the schedule, crew and gear", async () => {
    api = installFakeApi(ready());
    renderWithShop(<JobPage id={EVENT_ID} />);
    expect(await screen.findByRole("heading", { name: "Harbor Gala" })).toBeTruthy();
    expect(screen.getByText(copy.job.loadIn)).toBeTruthy();
    expect(screen.getByText(/12:00 PM/)).toBeTruthy();
    expect(screen.getByText(copy.job.show)).toBeTruthy();
    expect(screen.getByText(/6:00 PM/)).toBeTruthy();
    expect(await screen.findByText("Avery Lane")).toBeTruthy();
    expect(await screen.findByText("Wedge monitor")).toBeTruthy();
    const gearCall = api.callsTo("GET", "/api/stagera/equipment_reservations")[0];
    expect(gearCall?.url.searchParams.get("event_id")).toBe(EVENT_ID);
    expect(gearCall?.url.searchParams.get("expand")).toBe("equipment");
    const slotCall = api.callsTo("GET", "/api/stagera/shift_role_slots")[0];
    expect(slotCall?.url.searchParams.get("event_id")).toBe(EVENT_ID);
  });

  it("shows empty crew and gear", async () => {
    api = installFakeApi({
      ...ready(),
      "GET /api/stagera/shift_role_slots": { body: emptySlotsForEvent },
      "GET /api/stagera/equipment_reservations": { body: emptyPage },
    });
    renderWithShop(<JobPage id={EVENT_ID} />);
    expect(await screen.findByText(copy.job.noCrew)).toBeTruthy();
    expect(await screen.findByText(copy.job.noGear)).toBeTruthy();
  });

  it("shows an error", async () => {
    api = installFakeApi({
      ...ready(),
      [`GET /api/stagera/events/${EVENT_ID}`]: { status: 404, body: { error: { code: "not_found", message: "Event not found" } } },
    });
    renderWithShop(<JobPage id={EVENT_ID} />);
    expect(await screen.findByText(copy.states.errorTitle)).toBeTruthy();
    expect(screen.getByText(copy.errors.not_found)).toBeTruthy();
  });

  it("assigns crew only through prepare, the shown summary and a click", async () => {
    api = installFakeApi({
      ...ready(),
      "GET /api/stagera/crew_members": { body: crewMembers },
      "POST /api/actions/prepare": { status: 201, body: preparedAssign },
      "POST /api/actions/execute": { status: 200, body: { data: { status: "assigned" } } },
    });
    renderWithShop(<JobPage id={EVENT_ID} />);
    await screen.findByRole("heading", { name: "Harbor Gala" });
    fireEvent.click(await screen.findByRole("button", { name: copy.job.assign }));
    const picker = await screen.findByRole("combobox", { name: copy.job.pickCrew });
    expect(screen.queryByRole("option", { name: "Old Hand" })).toBeNull();
    fireEvent.change(picker, { target: { value: CREW_ID } });
    fireEvent.click(screen.getByRole("button", { name: copy.job.review }));
    expect(await screen.findByText(preparedAssign.preview.summary)).toBeTruthy();
    const prepareCall = api.callsTo("POST", "/api/actions/prepare")[0];
    expect(JSON.parse(prepareCall?.body ?? "{}")).toEqual({
      action: "crew.assign",
      input: { slot_id: SLOT_OPEN_ID, crew_member_id: CREW_ID },
    });
    expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(0);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: copy.confirm.yes }));
    });
    await waitFor(() => expect(api?.callsTo("POST", "/api/actions/execute")).toHaveLength(1));
    expect(await screen.findByText(copy.job.assigned)).toBeTruthy();
  });
});

describe("Gear out", () => {
  it("shows loading", () => {
    api = installFakeApi({ "GET /api/stagera/equipment_reservations": "pending" });
    renderWithShop(<GearOutPage />);
    expect(screen.getByText(copy.gear.loading)).toBeTruthy();
  });

  it("lists what is out, soonest due first, and marks overdue gear", async () => {
    api = installFakeApi({ "GET /api/stagera/equipment_reservations": { body: gearOut } });
    renderWithShop(<GearOutPage />);
    expect(await screen.findByText("Moving head")).toBeTruthy();
    expect(screen.getByText("Mixing console")).toBeTruthy();
    const rows = screen.getAllByRole("listitem");
    expect(rows[0]?.textContent).toContain("Moving head");
    expect(rows[0]?.textContent).toContain(copy.gear.overdue);
    expect(rows[1]?.textContent).not.toContain(copy.gear.overdue);
    const call = api.callsTo("GET", "/api/stagera/equipment_reservations")[0];
    expect(call?.url.searchParams.get("status")).toBe("checked_out");
    expect(call?.url.searchParams.get("expand")).toBe("equipment,event");
  });

  it("follows the next page", async () => {
    let page = 0;
    api = installFakeApi({
      "GET /api/stagera/equipment_reservations": () => {
        page += 1;
        return page === 1
          ? { body: { data: [gearOut.data[0]], pagination: { next_cursor: "c2", has_more: true } } }
          : { body: { data: [gearOut.data[1]], pagination: { next_cursor: null, has_more: false } } };
      },
    });
    renderWithShop(<GearOutPage />);
    expect(await screen.findByText("Mixing console")).toBeTruthy();
    const second = api.callsTo("GET", "/api/stagera/equipment_reservations")[1];
    expect(second?.url.searchParams.get("cursor")).toBe("c2");
  });

  it("shows empty", async () => {
    api = installFakeApi({ "GET /api/stagera/equipment_reservations": { body: emptyPage } });
    renderWithShop(<GearOutPage />);
    expect(await screen.findByText(copy.gear.empty)).toBeTruthy();
  });

  it("shows an error", async () => {
    api = installFakeApi({ "GET /api/stagera/equipment_reservations": SERVER_ERROR });
    renderWithShop(<GearOutPage />);
    expect(await screen.findByText(copy.states.errorTitle)).toBeTruthy();
  });
});

it("shows insufficient scope when 403 insufficient_scope is returned", async () => {
  api = installFakeApi({ "GET /api/stagera/shift_role_slots": { status: 403, body: { error: { code: "insufficient_scope" } } } });
  renderWithShop(<TodayPage />);
  await waitFor(() => expect(document.body.textContent).toContain("Your role cannot see this."));
});
