// Made-up shop data for `npm run dev:fake` and tests, dated from `today` so
// the Today and Gear out pages always have something to show. Every name here
// is invented.
const ZONE = "America/Chicago";

export const FAKE_SHOP_ZONE = ZONE;
export const FAKE_EVENT_TODAY = "00000000-0000-4000-8000-00000000e001";
export const FAKE_EVENT_TOMORROW = "00000000-0000-4000-8000-00000000e002";
export const FAKE_OPEN_SLOT = "00000000-0000-4000-8000-00000000a002";
export const FAKE_CREW = "00000000-0000-4000-8000-00000000c001";

export function todayInZone(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function plus(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** A clock time on `day` in the shop's zone, taking Chicago as UTC-6 (in summer it shows an hour later). */
function at(day: string, hour: number, minute = 0): string {
  const guess = new Date(`${day}T00:00:00Z`);
  guess.setUTCHours(hour + 6, minute);
  return guess.toISOString().replace(".000Z", "+00:00");
}

function slot(id: string, event: string, day: string, role: string, qty: number, booked: string[], hour: number) {
  return {
    id,
    slot_id: id,
    event_id: event,
    role_id: null,
    role_name: role,
    quantity: qty,
    filled_count: booked.length,
    open_positions: Math.max(0, qty - booked.length),
    is_open: qty > booked.length,
    status: "open",
    call_time: at(day, hour),
    end_time: at(day, hour + 9),
    event_day_shift_id: null,
    event_job_id: null,
    day_shift: null,
    shift_date: day,
    shift_date_source: "call_time",
    notes: null,
    candidates: booked.map((name, i) => ({
      candidate_id: `${id}-c${i}`,
      crew_member: { id: `${id}-m${i}`, name },
      status: "confirmed",
      confirmed_at: null,
    })),
    updated_at: `${day}T00:00:00Z`,
    changed_at: `${day}T00:00:00Z`,
  };
}

function shop(today: string) {
  const tomorrow = plus(today, 1);
  const events = [
    { id: FAKE_EVENT_TODAY, name: "Riverside Gala (made up)", event_date: today, venue: "Pier 9", status: "confirmed" },
    { id: FAKE_EVENT_TOMORROW, name: "Winter Market (made up)", event_date: tomorrow, venue: "Town Hall", status: "confirmed" },
  ];
  const slots = [
    slot("00000000-0000-4000-8000-00000000a001", FAKE_EVENT_TODAY, today, "A1", 1, ["Sam Example"], 8),
    slot(FAKE_OPEN_SLOT, FAKE_EVENT_TODAY, today, "Stagehand", 2, ["Lee Sample"], 9),
    slot("00000000-0000-4000-8000-00000000a003", FAKE_EVENT_TOMORROW, tomorrow, "LD", 1, [], 10),
  ];
  const job = (id: string, day: string, name: string) => ({
    id,
    name,
    status: "confirmed",
    status_label: "Confirmed",
    event_type: "corporate",
    start_date: day,
    end_date: day,
    event_date: day,
    event_start_time: "18:00:00",
    event_end_time: "23:00:00",
    venue: "Pier 9",
    load_in_date: day,
    load_in_start_time: "12:00:00",
    load_in_end_time: null,
    load_out_date: plus(day, 1),
    load_out_start_time: "00:30:00",
    load_out_end_time: null,
    event_number: "EVT-0000-0001",
    client_quiet: false,
    tracking_only: false,
    created_at: `${day}T00:00:00Z`,
    updated_at: `${day}T00:00:00Z`,
  });
  const reservation = (id: string, event: string, name: string, qty: number, status: string, start: string, end: string) => ({
    id,
    equipment_id: `${id}-eq`,
    event_id: event,
    vehicle_id: null,
    truck_position: null,
    start_date: start,
    end_date: end,
    quantity: qty,
    reservation_status: status,
    created_at: `${start}T00:00:00Z`,
    equipment: { id: `${id}-eq`, name, daily_rate: 0 },
    event: { id: event, name: events.find((e) => e.id === event)?.name ?? "", venue: "Pier 9", start_date: start, end_date: end },
  });
  const gear = [
    reservation("r1", FAKE_EVENT_TODAY, "Wedge monitor", 4, "checked_out", plus(today, -3), plus(today, -1)),
    reservation("r2", FAKE_EVENT_TODAY, "Moving head", 8, "checked_out", today, plus(today, 2)),
    reservation("r3", FAKE_EVENT_TOMORROW, "Mixing console", 1, "confirmed", tomorrow, plus(tomorrow, 1)),
  ];
  const crew = [
    { id: FAKE_CREW, first_name: "Jordan", last_name: "Example", is_active: true, email: null, created_at: "", worker_classification: "w2", updated_at: "", onboarding_forms: {} },
  ];
  return { today, tomorrow, events, slots, job, gear, crew };
}

const page = (data: unknown[]) => ({ data, pagination: { next_cursor: null, has_more: false } });

/** The reply for one read, or null when the fake does not know the path. */
export function fakeShopRead(path: string, query: URLSearchParams, now: Date): unknown {
  const s = shop(todayInZone(now));
  if (path === "/account_settings") return { data: { company_name: "Made-up Sound Co", timezone: ZONE } };
  if (path === "/shift_role_slots") {
    const eventId = query.get("event_id");
    if (eventId) {
      const event = s.events.find((e) => e.id === eventId);
      if (!event) return null;
      return { data: s.slots.filter((x) => x.event_id === eventId), event, timezone: ZONE, day_shifts: [], roles: [], truncated: false };
    }
    const from = query.get("start_date") ?? s.today;
    const to = query.get("end_date") ?? s.tomorrow;
    const rows = s.slots.filter((x) => x.shift_date >= from && x.shift_date <= to);
    const ids = new Set(rows.map((x) => x.event_id));
    return { data: rows, events: s.events.filter((e) => ids.has(e.id)), window: { start_date: from, end_date: to }, timezone: ZONE, day_shifts: [], roles: [], truncated: false };
  }
  const eventMatch = /^\/events\/([0-9a-f-]{36})$/.exec(path);
  if (eventMatch) {
    const event = s.events.find((e) => e.id === eventMatch[1]);
    return event ? { data: s.job(event.id, event.event_date, event.name) } : null;
  }
  if (path === "/equipment_reservations") {
    const eventId = query.get("event_id");
    const status = query.get("status");
    return page(s.gear.filter((g) => (!eventId || g.event_id === eventId) && (!status || g.reservation_status === status)));
  }
  if (path === "/crew_members") return page(s.crew);
  if (path === "/events") return page(s.events);
  return null;
}
