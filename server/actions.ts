// Prepared changes waiting for the person to confirm. Stagera's prepare step
// returns a single-use, five-minute confirmation token; it stays here in the
// server, keyed by a random id that is all the browser ever sees. Execute
// takes only that id and sends Stagera the exact input that was prepared.
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

export const CONFIRMATION_WINDOW_MS = 5 * 60_000;

export type QuoteAmounts = { subtotal: number; tax_rate: number; tax_amount: number; total_amount: number };

export type PreparedChange = {
  id: string;
  action: string;
  input: Record<string, unknown>;
  quoteAmounts: QuoteAmounts | null;
  confirmationToken: string;
  idempotencyKey: string;
  expiresAt: number;
};

export type TakeResult =
  | { ok: true; change: PreparedChange }
  | { ok: false; code: "not_prepared" | "prepare_expired" };

export class PreparedStore {
  private readonly items = new Map<string, PreparedChange>();

  constructor(private readonly now: () => number) {}

  add(input: Omit<PreparedChange, "id" | "idempotencyKey" | "expiresAt"> & { upstreamExpiresAt: number }): PreparedChange | null {
    this.prune();
    if (input.upstreamExpiresAt <= this.now()) return null;
    const cap = this.now() + CONFIRMATION_WINDOW_MS;
    const change: PreparedChange = {
      id: randomBytes(18).toString("base64url"),
      action: input.action,
      input: input.input,
      quoteAmounts: input.quoteAmounts,
      confirmationToken: input.confirmationToken,
      idempotencyKey: randomUUID(),
      expiresAt: Math.min(cap, input.upstreamExpiresAt),
    };
    this.items.set(change.id, change);
    return change;
  }

  /** Removes the change and returns it; a second take of the same id fails. */
  take(id: string): TakeResult {
    const change = this.items.get(id);
    if (!change) return { ok: false, code: "not_prepared" };
    this.items.delete(id);
    if (this.now() >= change.expiresAt) return { ok: false, code: "prepare_expired" };
    return { ok: true, change };
  }

  /** Forgets every prepared change (sign-out). */
  clear(): void {
    this.items.clear();
  }

  private prune(): void {
    const now = this.now();
    for (const [id, change] of this.items) if (now > change.expiresAt) this.items.delete(id);
  }
}

export function loadActionNames(catalogPath: string): Set<string> {
  const parsed = JSON.parse(readFileSync(catalogPath, "utf8")) as { actions?: { name?: unknown }[] };
  const names = (parsed.actions ?? []).map((a) => a.name).filter((n): n is string => typeof n === "string");
  return new Set(names);
}
