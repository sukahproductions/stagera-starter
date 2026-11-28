// The only place the server writes log lines. It takes an event name and a few
// plain fields, never a request, a response or a header. Any value registered
// as a secret is replaced before the line is written, as a second guard.
type Field = string | number | boolean | null;

const secrets = new Set<string>();

export function registerSecret(value: string | null | undefined): void {
  if (value && value.length >= 8) secrets.add(value);
}

export function forgetSecret(value: string | null | undefined): void {
  if (value) secrets.delete(value);
}

function redact(text: string): string {
  let out = text;
  for (const secret of secrets) out = out.split(secret).join("[redacted]");
  return out;
}

/**
 * The one line allowed to show the one-time link with its secret: printed once
 * at start, to the terminal of the person who ran the command.
 */
export function printLoginLink(url: string): void {
  console.log(["", "  Open this link in your browser (it works for this run only):", "", `    ${url}`, ""].join("\n"));
}

/** A plain line for the person running the server. */
export function say(text: string): void {
  console.log(redact(text));
}

export function log(event: string, fields: Record<string, Field> = {}): void {
  const parts = Object.entries(fields).map(([key, value]) => `${key}=${String(value)}`);
  console.log(redact(`[starter] ${event}${parts.length ? ` ${parts.join(" ")}` : ""}`));
}
