// Validate untrusted replies before showing a confirmation or reporting success.
// Each built-in action has a preview check and a corresponding execution check.
import type { PreparedChange, QuoteAmounts } from "./actions";

type Row = Record<string, unknown>;

export function isRecord(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function sameLink(requested: unknown, returned: unknown): boolean {
  return requested == null ? returned == null : uuid(requested) && returned === requested;
}

// Stagera adds defaults and calculated fields, especially to priced quote lines.
function matchesFields(input: Row, row: Row, except: string[] = []): boolean {
  return Object.entries(input).every(([key, value]) =>
    except.includes(key) || row[key] === value || (typeof value === "string" && row[key] === value.trim()));
}

function eventTime(value: unknown): number {
  if (!hasText(value) || !/^\d{4}-\d{2}-\d{2}(?:T.+)?$/.test(value)) return NaN;
  const day = value.slice(0, 10);
  const date = new Date(day);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return NaN;
  return Date.parse(value);
}

function matchesEvent(input: Row, row: Row): boolean {
  // The resolver previews a calendar date. The inserted event can return the
  // corresponding database timestamp, e.g. midnight with a UTC offset.
  const start = eventTime(input.start_date);
  const end = eventTime(input.end_date);
  return hasText(input.name) && hasText(row.venue) && (hasText(input.venue) || uuid(input.venue_id)) &&
    start <= end && start === eventTime(row.start_date) && end === eventTime(row.end_date) &&
    sameLink(input.client_id, row.client_id) && matchesFields(input, row, ["start_date", "end_date", "client_id"]);
}

function matchesEquipment(input: Row, row: Row): boolean {
  if (!uuid(input.id) || Object.keys(input).length < 2) return false;
  const rate = input.daily_rate;
  if (rate !== undefined && (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0)) return false;
  return matchesFields(input, row, ["id"]);
}

function matchesLines(requested: unknown, priced: unknown): boolean {
  if (!Array.isArray(requested) || !requested.length || !Array.isArray(priced) || priced.length !== requested.length) return false;
  return requested.every((line, index) => {
    const row: unknown = priced[index];
    return isRecord(line) && isRecord(row) && hasText(line.description) &&
      typeof line.quantity === "number" && line.quantity > 0 && Number.isFinite(line.quantity) &&
      Number.isFinite(row.unit_price) && (row.factor === undefined || Number.isFinite(row.factor)) &&
      sameLink(line.equipment_id, row.equipment_id) && matchesFields(line, row);
  });
}

// Keep only the four approved numbers. The provider computes tax and discounts.
function readAmounts(value: unknown): QuoteAmounts | null {
  if (!isRecord(value)) return null;
  const { subtotal, tax_rate, tax_amount, total_amount } = value;
  if (typeof subtotal !== "number" || typeof tax_rate !== "number" ||
      typeof tax_amount !== "number" || typeof total_amount !== "number" ||
      ![subtotal, tax_rate, tax_amount, total_amount].every(Number.isFinite)) return null;
  return { subtotal, tax_rate, tax_amount, total_amount };
}

function usablePreview(action: string, input: Row, preview: unknown): preview is Row {
  if (!isRecord(preview) || !hasText(preview.summary)) return false;
  const { target, changes, warnings, status_transition: transition } = preview;
  if (warnings !== undefined && (!Array.isArray(warnings) || !warnings.every(hasText))) return false;
  if (target != null && !isRecord(target)) return false;
  if (!isRecord(changes) || Object.keys(changes).length === 0) return false;
  switch (action) {
    case "crew.assign":
      return isRecord(target) && uuid(target.id) && target.id === input.slot_id &&
        uuid(changes.crew_member_id) && changes.crew_member_id === input.crew_member_id &&
        (changes.allow_conflicts ?? false) === (input.allow_conflicts ?? false) &&
        (changes.double_book_reason ?? null) === (input.double_book_reason ?? null);
    case "event.create":
      return target === null && !("id" in changes) && matchesEvent(input, changes);
    case "equipment.update":
      return isRecord(target) && target.id === input.id && matchesEquipment(input, changes) &&
        Object.keys(changes).every((key) => key !== "id" && Object.hasOwn(input, key));
    case "quote.create":
      return target === null && !("id" in changes) && isRecord(transition) && transition.from === null && transition.to === "draft" &&
        hasText(input.title) && sameLink(input.event_id, changes.event_id) && sameLink(input.client_id, changes.client_id) &&
        matchesFields(input, changes, ["line_items"]) && matchesLines(input.line_items, changes.line_items);
    default:
      return true;
  }
}

export function parsePreparation(action: string, input: Row, body: unknown) {
  if (!isRecord(body) || body.error || !isRecord(body.data)) return null;
  const { action: returned, confirmation_token: token, expires_at: expires, preview } = body.data;
  if (returned !== action || !hasText(token) || !/^[A-Za-z0-9_-]+$/.test(token) || !hasText(expires)) return null;
  const expiresAt = Date.parse(expires);
  if (!Number.isFinite(expiresAt) || !usablePreview(action, input, preview)) return null;
  if (JSON.stringify(preview).includes(token)) return null;
  const quoteAmounts = action === "quote.create" ? readAmounts(preview.amounts) : null;
  if (action === "quote.create" && !quoteAmounts) return null;
  return { token, expiresAt, preview, quoteAmounts };
}

export function validExecution(change: PreparedChange, status: number, body: unknown): boolean {
  if (!isRecord(body) || body.error || !isRecord(body.data) || !Object.keys(body.data).length) return false;
  const { action, input, quoteAmounts } = change;
  const { data } = body;
  switch (action) {
    case "crew.assign":
      return status === 201 && data.status === "confirmed" && uuid(data.candidate_id) &&
        uuid(data.slot_id) && data.slot_id === input.slot_id &&
        uuid(data.crew_member_id) && data.crew_member_id === input.crew_member_id;
    case "event.create":
      return status === 201 && uuid(data.id) && matchesEvent(input, data);
    case "equipment.update":
      return status === 200 && data.id === input.id && matchesEquipment(input, data);
    case "quote.create":
      // The create receipt omits line items, links and tax rate. Check those
      // fields when present, and always check the approved totals.
      return status === 201 && uuid(data.id) && hasText(data.quote_number) && data.status === "draft" &&
        hasText(input.title) && data.title === input.title.trim() && quoteAmounts !== null &&
        data.subtotal === quoteAmounts.subtotal && data.tax_amount === quoteAmounts.tax_amount &&
        data.total_amount === quoteAmounts.total_amount &&
        (!("line_items" in data) || matchesLines(input.line_items, data.line_items)) &&
        (!("tax_rate" in data) || data.tax_rate === quoteAmounts.tax_rate) &&
        (!("event_id" in data) || sameLink(input.event_id, data.event_id)) &&
        (!("client_id" in data) || sameLink(input.client_id, data.client_id));
    default:
      return [200, 201, 202].includes(status);
  }
}
