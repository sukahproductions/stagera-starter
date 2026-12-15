// All sample records belong to a single fake server. Restarting it creates
// a fresh shop and moves the sample calendar to today.
import { randomUUID } from "node:crypto";

export const FAKE_SHOP_ZONE = "America/Chicago";
const id = (key: number) => "00000000-0000-4000-8000-" + key.toString(16).padStart(12, "0");
export const FAKE_EVENT_TODAY = id(0xe001);
export const FAKE_EVENT_TOMORROW = id(0xe002);
export const FAKE_OPEN_SLOT = id(0xa002);
export const FAKE_CREW = id(0xc001);

export function todayInZone(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: FAKE_SHOP_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

function plus(day: string, days: number): string {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// All sample shifts begin after the Chicago daylight saving time change.
function at(day: string, hour: number): string {
  const noon = new Date(day + "T12:00:00Z");
  const localHour = new Intl.DateTimeFormat("en-US", {
    timeZone: FAKE_SHOP_ZONE, hour: "numeric", hourCycle: "h23",
  }).format(noon);
  noon.setUTCHours(hour + 12 - Number(localHour));
  return noon.toISOString();
}

type StarterLine = { equipment_id: string; quantity: number; factor: number; unit_price: number };
export type QuoteLine = {
  description: string;
  quantity: number;
  item_type: string;
  rate_type: string;
  factor: number;
  unit_price: number;
  equipment_id?: string;
};

export type SampleQuote = {
  id: string;
  quote_number: string;
  title: string;
  event_id: string;
  client_id: string | null;
  status: "draft";
  line_items: QuoteLine[];
  line_count: number;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  notes: string;
  updated_at: string;
};

export type EventInput = { name: string; venue: string; start_date: string; end_date: string; client_id: string | null };

export function makeEvent(input: EventInput, sequence: number, eventId: string = randomUUID(), starterLines: StarterLine[] = []) {
  return {
    ...input,
    id: eventId,
    event_number: "EVT-" + sequence,
    event_date: input.start_date,
    load_in_date: input.start_date,
    load_out_date: input.end_date,
    starter_lines: starterLines,
    venue_address: "",
    notes: "",
    status: "confirmed",
    status_label: "Confirmed",
    event_start_time: "18:00:00",
    event_end_time: "23:00:00",
    load_in_start_time: "12:00:00",
    load_out_start_time: "23:30:00",
  };
}

export function candidate(crewId: string, name: string) {
  return {
    candidate_id: randomUUID(),
    crew_member: { id: crewId, name },
    status: "confirmed",
    confirmed_at: null,
  };
}

function slot(slotId: string, event: string, day: string, role: string, quantity: number, hour: number, booked: string[] = []) {
  return {
    id: slotId, slot_id: slotId, event_id: event, role_name: role, quantity,
    filled_count: booked.length, open_positions: quantity - booked.length, is_open: quantity > booked.length,
    status: "open", call_time: at(day, hour), end_time: at(day, hour + 9), shift_date: day,
    candidates: booked.map((name) => candidate(randomUUID(), name)),
  };
}

export function createShop(now: Date = new Date()) {
  const today = todayInZone(now);
  const tomorrow = plus(today, 1);
  const organizations = [
    { name: "Riverside Arts Foundation", contact: "Alex Park" },
    { name: "Winter Market Association", contact: "Blair Green" },
    { name: "Harbor Business Council", contact: "Cameron Hill" },
  ];
  const clients = organizations.map(({ name }, index) => ({
    id: id(0xd001 + index), name, is_organization: true, email: "office" + index + "@example.com", phone: "312-555-010" + index,
  }));
  const contacts = organizations.map(({ contact }, index) => ({
    id: id(0xd101 + index), client_id: id(0xd001 + index), name: contact,
    email: "events" + index + "@example.com", phone: "312-555-011" + index, title: "Producer", is_primary: true,
  }));
  const crew = [{ id: FAKE_CREW, first_name: "Jordan", last_name: "Example", is_active: true }];
  const slots = [
    slot(id(0xa001), FAKE_EVENT_TODAY, today, "A1", 1, 8, ["Sam Example"]),
    slot(FAKE_OPEN_SLOT, FAKE_EVENT_TODAY, today, "Stagehand", 2, 9, ["Lee Sample"]),
    slot(id(0xa003), FAKE_EVENT_TOMORROW, tomorrow, "LD", 1, 10),
  ];

  const categories = [
    { id: id(0xb001), name: "Audio" },
    { id: id(0xb002), name: "Lighting" },
    { id: id(0xb003), name: "Video" },
  ];
  const equipment = [
    { id: id(1), name: "Wireless microphone", category_id: id(0xb001), daily_rate: 45, stock_quantity: 12 },
    { id: id(2), name: "12″ powered speaker", category_id: id(0xb001), daily_rate: 85, stock_quantity: 12 },
    { id: id(3), name: "16-channel mixer", category_id: id(0xb001), daily_rate: 110, stock_quantity: 3 },
    { id: id(4), name: "LED uplight", category_id: id(0xb002), daily_rate: 20, stock_quantity: 36 },
    { id: id(5), name: "75″ LED display", category_id: id(0xb003), daily_rate: 225, stock_quantity: 4 },
    { id: id(6), name: "Projection screen", category_id: id(0xb003), daily_rate: 75, stock_quantity: 5 },
  ];
  const starters = (quantities: number[], factor: number) => equipment.flatMap((item, index) => {
    const quantity = quantities[index];
    return quantity ? [{ equipment_id: item.id, quantity, factor, unit_price: item.daily_rate }] : [];
  });
  const gala = makeEvent({
    name: "Riverside Gala", venue: "Pier 9 Ballroom", client_id: id(0xd001), start_date: today, end_date: tomorrow,
  }, 1042, FAKE_EVENT_TODAY, starters([8, 4, 1, 12], 2));
  const market = makeEvent({
    name: "Winter Market", venue: "Town Hall", client_id: id(0xd002), start_date: plus(today, 2), end_date: plus(today, 4),
  }, 1043, FAKE_EVENT_TOMORROW, starters([8, 2, 0, 0, 1], 3));
  const conference = makeEvent({
    name: "Harbor Conference", venue: "Harbor Center", client_id: id(0xd003), start_date: plus(today, -1), end_date: tomorrow,
  }, 1044, id(0xe003));
  gala.venue_address = "9 Riverside Drive";
  gala.notes = "Use the north loading dock.";
  market.venue_address = "200 Market Street";
  market.notes = "Prep lighting the day before load-in.";
  conference.venue_address = "24 Harbor Avenue";
  conference.notes = "Return the equipment after the closing session.";
  const events = [gala, market, conference];

  // Confirmed bookings are separate from the draft lines. In particular,
  // eight requested microphones exceed the six left for the gala.
  const bookings = (event: typeof gala, quantities: number[], status: string) => equipment.map((item, index) => ({
    id: randomUUID(), event_id: event.id, equipment_id: item.id, quantity: quantities[index] ?? 0,
    start_date: event.start_date, end_date: event.end_date, reservation_status: status,
    equipment: item, event: { id: event.id, name: event.name, venue: event.venue },
  }));
  const reservations = [
    ...bookings(conference, [6, 2, 1, 12, 2, 1], "checked_out"),
    ...bookings(market, [2, 7, 2, 24, 1, 4], "confirmed"),
  ];
  const pickLists = events.map((event) => {
    const listId = randomUUID();
    // Riverside's proposed pull is a planning document. Nothing has been
    // reserved or loaded for that job. Only the conference is checked out.
    const proposed = event.id === gala.id;
    const loaded = event.id === conference.id;
    const rows = proposed ? equipment.flatMap((item) => {
      const line = event.starter_lines.find((entry) => entry.equipment_id === item.id);
      return line ? [{ equipment_id: item.id, equipment: item, quantity: line.quantity }] : [];
    }) : reservations.filter((row) => row.event_id === event.id);
    return {
      id: listId, event_id: event.id, name: event.name + (proposed ? " draft pull" : " pull"),
      status: proposed ? "draft" : loaded ? "checked_out" : "generated",
      items: rows.map((row) => ({
        id: randomUUID(), pick_list_id: listId, equipment_id: row.equipment_id, equipment: row.equipment,
        quantity: row.quantity, picked_quantity: loaded ? row.quantity : 0, loaded_quantity: loaded ? row.quantity : 0,
        returned_quantity: 0, outstanding_quantity: loaded ? row.quantity : 0,
        stage: loaded ? "loaded" : "pending", custom_description: null,
      })),
    };
  });
  const quotes: SampleQuote[] = [];
  return { today, tomorrow, clients, contacts, crew, slots, categories, equipment, events, reservations, pickLists, quotes };
}

export type FakeShop = ReturnType<typeof createShop>;
