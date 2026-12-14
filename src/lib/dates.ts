// Dates and times in the shop's own time zone, written the way people say
// them (8:00 AM, Fri, Nov 27).
function plain(text: string): string {
  return text.replace(/[\u202f\u00a0]/g, " ");
}

function safeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(0);
    return timeZone;
  } catch {
    return "UTC";
  }
}

/** YYYY-MM-DD for `now` in the shop's time zone. */
export function dayIn(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: safeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDays(day: string, count: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/** The date part of a date or a timestamp. */
export function datePart(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^\d{4}-\d{2}-\d{2}/.exec(value);
  return match ? match[0] : null;
}

/** An ISO timestamp is an instant, while a plain date is already the shop's day. */
export function reservationDay(value: string | null | undefined, zone: string): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : dayIn(zone, date);
}

/** A timestamp with zone, shown as a clock time in the shop's zone. */
export function clockTime(value: string | null | undefined, timeZone: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return plain(
    new Intl.DateTimeFormat("en-US", { timeZone: safeZone(timeZone), hour: "numeric", minute: "2-digit" }).format(date),
  );
}

/** A wall-clock time such as "18:00:00" (no zone), shown as 6:00 PM. */
export function wallTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = match[2] ?? "00";
  const suffix = hours >= 12 ? "PM" : "AM";
  const twelve = hours % 12 === 0 ? 12 : hours % 12;
  return `${twelve}:${minutes} ${suffix}`;
}

/** A calendar day such as 2026-11-27, shown as Fri, Nov 27. */
export function dayLabel(day: string | null | undefined): string | null {
  const only = datePart(day);
  if (!only || Number.isNaN(Date.parse(only))) return null;
  return plain(
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(
      new Date(`${only}T12:00:00Z`),
    ),
  );
}
