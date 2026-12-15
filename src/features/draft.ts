// Draft math uses cents. Stagera's preview is authoritative for the saved totals.
import type { components } from "../api/schema";
import type { KnownActionInputs, Prepared } from "../lib/actions";
import { readAllPages, stageraGetAs, type ReadPath } from "../lib/api";

export type Named = { id: string; name: string };
export type EventRow = components["schemas"]["Event"] & Named;
export type Equipment = components["schemas"]["Equipment"] & Named;
export type Quote = components["schemas"]["Quote"] & { id: string };
export type Availability = {
  equipment_id: string;
  name: string;
  stock_quantity: number;
  reserved_quantity: number;
  held_quantity: number;
  available_quantity: number;
};
export type RentalWindow = { start: string; end: string };
export type Line = {
  key: string;
  type: "equipment" | "crew" | "service";
  equipmentId?: string;
  description: string;
  quantity: string;
  days: string;
  rate: string;
};
export type Draft = {
  title: string;
  clientId: string;
  notes: string;
  lines: Line[];
  saving?: string;
  rejection?: string;
  saved?: { id: string; number: string };
  uncertain?: boolean;
};

type Page<T> = { data: T[]; pagination?: { has_more: boolean; next_cursor?: string | null } };
export function list<T>(path: ReadPath) {
  return readAllPages<T>((cursor) => stageraGetAs<Page<T>>(path, { query: { limit: 100, cursor } }));
}

export function rentalWindow(job: EventRow): RentalWindow {
  const start = job.pack_date || job.load_in_date || job.start_date || job.event_date || "";
  return { start, end: job.unpack_date || job.load_out_date || job.end_date || job.event_date || job.start_date || start };
}

export function daysIn({ start, end }: RentalWindow) {
  return 1 + (Date.parse(end) - Date.parse(start)) / 86_400_000;
}

export function equipmentLine(item: Equipment, days: number): Line {
  return {
    key: item.id, type: "equipment", equipmentId: item.id, description: item.name,
    quantity: "1", days: String(days || 1), rate: item.daily_rate == null ? "" : String(item.daily_rate),
  };
}

export function initialDraft(job: EventRow, items: Equipment[], sample: boolean): Draft {
  const draft: Draft = { title: job.name, clientId: job.client_id ?? "", notes: "", lines: [] };
  if (sample) {
    // Only the in-process sample API supplies a suggested equipment list.
    type SampleJob = EventRow & { starter_lines?: { equipment_id: string; quantity: number; factor?: number; unit_price?: number }[] };
    for (const seed of (job as SampleJob).starter_lines ?? []) {
      const item = items.find((row) => row.id === seed.equipment_id);
      if (!item) continue;
      const line = equipmentLine(item, seed.factor ?? daysIn(rentalWindow(job)));
      draft.lines.push({ ...line, quantity: String(seed.quantity), rate: String(seed.unit_price ?? line.rate) });
    }
  }
  return draft;
}

const price = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function money(amount: number | null | undefined, sample: boolean) {
  if (amount == null || !Number.isFinite(amount)) return "Unavailable";
  return (sample ? "$" : "") + price.format(amount);
}

export function validRate(rate: string) {
  return /^\d{1,8}(?:\.\d{1,2})?$/.test(rate);
}

function whole(value: string) {
  return /^\d{1,4}$/.test(value) && Number(value) > 0;
}

export function lineCents(line: Line) {
  if (!validRate(line.rate) || !whole(line.quantity) || !whole(line.days)) return Number.NaN;
  const cents = Math.round(Number(line.rate) * 100) * Number(line.quantity) * Number(line.days);
  return Number.isSafeInteger(cents) ? cents : Number.NaN;
}

export function quoteInput(eventId: string, draft: Draft): KnownActionInputs["quote.create"] {
  return {
    title: draft.title.trim(),
    event_id: eventId,
    ...(draft.clientId ? { client_id: draft.clientId } : {}),
    ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
    line_items: draft.lines.map((line) => ({
      description: line.description.trim(), item_type: line.type, quantity: Number(line.quantity),
      rate_type: "per_day", factor: Number(line.days), unit_price: Number(line.rate),
      ...(line.equipmentId ? { equipment_id: line.equipmentId } : {}),
    })),
  };
}

// A create preview must actually create a draft and expose the server totals.
// If the API changes, refuse a review that could conceal a send or new status.
export function checkDraftPreview(prepared: Prepared, input: KnownActionInputs["quote.create"]) {
  const amounts = prepared.details.amounts as Record<string, unknown> | undefined;
  const transition = prepared.details.status_transition as Record<string, unknown> | undefined;
  const changes = prepared.changes;
  const rows = changes.line_items;
  const linesMatch = Array.isArray(rows) && rows.length === input.line_items.length &&
    input.line_items.every((line, i) => Object.entries(line).every(([key, value]) => rows[i]?.[key] === value));
  if (prepared.action !== "quote.create" || transition?.to !== "draft" || transition.from != null ||
    !amounts || !["subtotal", "tax_amount", "tax_rate", "total_amount"].every((key) => Number.isFinite(amounts[key])) ||
    !linesMatch || (changes.notes ?? undefined) !== input.notes ||
    changes.event_id !== input.event_id || (changes.client_id ?? undefined) !== input.client_id ||
    changes.title !== input.title || prepared.details.recipients) {
    throw new Error("The preview did not match this draft. No change was made.");
  }
}
