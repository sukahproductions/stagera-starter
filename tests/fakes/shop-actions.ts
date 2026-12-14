// Preparation returns the preview plus the change to apply.
// Only the fake API calls apply(), after checking the confirmation proof.
import { randomUUID } from "node:crypto";
import { candidate, makeEvent, type FakeShop, type QuoteLine, type SampleQuote } from "./shop-data";

type Input = Record<string, unknown>;
export type FakeChange = {
  capability: string;
  preview: { summary: string; target: Input | null; changes: Input; warnings: string[] } & Input;
  apply: () => { status: number; data: object } | null;
};

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isoDay(value: unknown): value is string {
  if (!text(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function rate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && Math.round(value * 100) / 100 === value;
}

function validLine(value: unknown): value is QuoteLine {
  if (!value || typeof value !== "object") return false;
  const row = value as Input;
  return text(row.description) && text(row.item_type) && text(row.rate_type) &&
    typeof row.quantity === "number" && row.quantity > 0 &&
    typeof row.factor === "number" && row.factor > 0 && rate(row.unit_price) &&
    (row.equipment_id == null || text(row.equipment_id));
}

function assignment(shop: FakeShop | null, input: Input): FakeChange | null {
  const { slot_id, crew_member_id } = input;
  if (!text(slot_id) || !text(crew_member_id)) return null;
  const receipt = (candidate_id: string) => ({
    status: 201,
    data: {
      candidate_id, slot_id, crew_member_id, status: "confirmed",
      delivery_status: "not_requested", conflict_override_used: false,
    },
  });
  // The small protocol fixture accepts arbitrary IDs in server unit tests.
  if (!shop) return {
    capability: "crew:write",
    preview: {
      summary: "Assign Pat to A1 on Fake Gala",
      target: { id: slot_id }, changes: { crew_member_id }, warnings: [],
    },
    apply: () => receipt(randomUUID()),
  };
  const slot = shop.slots.find((row) => row.id === slot_id);
  const job = shop.events.find((row) => row.id === slot?.event_id);
  const person = shop.crew.find((row) => row.id === crew_member_id && row.is_active);
  if (!slot || !job || !person || !slot.is_open || slot.candidates.some((row) => row.crew_member.id === crew_member_id)) return null;
  const name = person.first_name + " " + person.last_name;
  const count = slot.filled_count;
  return {
    capability: "crew:write",
    preview: {
      summary: `Assign ${name} to ${slot.role_name} on ${job.name}`,
      target: { id: slot.id, event_id: job.id, event_name: job.name, role: slot.role_name },
      changes: { crew_member_id, crew_member_name: name }, warnings: [],
    },
    apply: () => {
      if (slot.filled_count !== count) return null;
      const assigned = candidate(crew_member_id, name);
      slot.candidates.push(assigned);
      slot.filled_count += 1;
      slot.open_positions -= 1;
      slot.is_open = slot.open_positions > 0;
      return receipt(assigned.candidate_id);
    },
  };
}

function quote(shop: FakeShop, input: Input): FakeChange | null {
  const { title, event_id, client_id, line_items, notes } = input;
  if (!text(title) || !text(event_id) || !shop.events.some((event) => event.id === event_id)) return null;
  if (client_id != null && (!text(client_id) || !shop.clients.some((client) => client.id === client_id))) return null;
  if (!Array.isArray(line_items) || !line_items.length || !line_items.every(validLine)) return null;
  let cents = 0;
  for (const line of line_items) {
    if (line.equipment_id && !shop.equipment.some((row) => row.id === line.equipment_id)) return null;
    cents += Math.round(line.quantity * line.factor * Math.round(line.unit_price * 100));
  }
  if (!Number.isSafeInteger(cents)) return null;
  const amounts = { subtotal: cents / 100, tax_rate: 0, tax_amount: 0, total_amount: cents / 100 };
  return {
    capability: "financial_documents:write",
    preview: {
      summary: "Create draft quote " + title,
      target: null, changes: input, amounts, status_transition: { from: null, to: "draft" },
      irreversible_effects: ["Creates a new quote version and audit record."], recipients: [], warnings: [],
    },
    apply: () => {
      const draft: SampleQuote = {
        id: randomUUID(), quote_number: "Q-" + (1042 + shop.quotes.length), title, status: "draft",
        event_id, client_id: text(client_id) ? client_id : null, notes: typeof notes === "string" ? notes : "",
        line_items, line_count: line_items.length, ...amounts, updated_at: new Date().toISOString(),
      };
      shop.quotes.unshift(draft);
      return { status: 201, data: draft };
    },
  };
}

export function prepareFakeAction(shop: FakeShop | null, action: string, input: Input): FakeChange | null {
  if (action === "crew.assign") return assignment(shop, input);
  if (!shop) return null;
  if (action === "quote.create") return quote(shop, input);
  if (action === "equipment.update") {
    const { id, daily_rate } = input;
    const item = shop.equipment.find((row) => row.id === id);
    if (!item || !rate(daily_rate)) return null;
    const before = item.daily_rate;
    return {
      capability: "equipment:write",
      preview: {
        summary: `Change ${item.name} from $${before.toFixed(2)} to $${daily_rate.toFixed(2)} per day`,
        target: { id, name: item.name }, changes: { daily_rate }, warnings: [],
      },
      apply: () => {
        if (item.daily_rate !== before) return null;
        item.daily_rate = daily_rate;
        return { status: 200, data: item };
      },
    };
  }
  if (action === "event.create") {
    const { name, client_id, venue, start_date, end_date } = input;
    if (!text(name) || !isoDay(start_date) || !isoDay(end_date) || start_date > end_date) return null;
    if (client_id != null && (!text(client_id) || !shop.clients.some((client) => client.id === client_id))) return null;
    if (!text(venue)) return null;
    return {
      capability: "events:write",
      preview: { summary: "Create job " + name, target: null, changes: input, warnings: [] },
      apply: () => {
        const event = makeEvent({
          name, client_id: text(client_id) ? client_id : null, venue, start_date, end_date,
        }, 1042 + shop.events.length);
        shop.events.unshift(event);
        return { status: 201, data: event };
      },
    };
  }
  return null;
}
