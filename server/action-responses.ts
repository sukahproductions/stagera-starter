// Validate untrusted action replies before turning them into confirmations
// or success notices. Extend this file when a new action has required fields.
type Row = Record<string, unknown>;

export function isRecord(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function hasTotals(value: unknown): value is Row {
  return isRecord(value) && [value.subtotal, value.tax_amount, value.total_amount].every(Number.isFinite);
}

function usablePreview(action: string, input: Row, preview: unknown): preview is Row {
  if (!isRecord(preview) || !hasText(preview.summary)) return false;
  const { target, changes, warnings, amounts, status_transition: transition } = preview;
  if (warnings !== undefined && (!Array.isArray(warnings) || !warnings.every(hasText))) return false;
  if (target != null && !isRecord(target)) return false;
  if (!isRecord(changes) || Object.keys(changes).length === 0) return false;
  if (action === "crew.assign") {
    return isRecord(target) && hasText(target.id) && target.id === input.slot_id &&
      hasText(changes.crew_member_id) && changes.crew_member_id === input.crew_member_id;
  }
  if (action === "quote.create") {
    return hasTotals(amounts) && Number.isFinite(amounts.tax_rate) &&
      isRecord(transition) && transition.from === null && transition.to === "draft" &&
      hasText(changes.title) && Array.isArray(changes.line_items) && changes.line_items.length > 0;
  }
  return true;
}

export function parsePreparation(action: string, input: Row, body: unknown) {
  if (!isRecord(body) || body.error || !isRecord(body.data)) return null;
  const { action: returned, confirmation_token: token, expires_at: expires, preview } = body.data;
  if (returned !== action || !hasText(token) || !/^[A-Za-z0-9_-]+$/.test(token) || !hasText(expires)) return null;
  const expiresAt = Date.parse(expires);
  if (!Number.isFinite(expiresAt) || !usablePreview(action, input, preview)) return null;
  if (JSON.stringify(preview).includes(token)) return null;
  return { token, expiresAt, preview };
}

export function validExecution(action: string, body: unknown): boolean {
  if (!isRecord(body) || body.error || !isRecord(body.data) || !Object.keys(body.data).length) return false;
  if (action !== "quote.create") return true;
  return hasText(body.data.id) && body.data.status === "draft" && hasTotals(body.data);
}
