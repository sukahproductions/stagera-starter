// Changes in Stagera always go: prepare, show, confirm, execute.
//
//   const prepared = await prepare("crew.assign", { slot_id, crew_member_id });
//   <ConfirmAction prepared={prepared} onDone={...} onCancel={...} />
//
// prepare() asks Stagera to check the change and returns its summary. Only
// <ConfirmAction> can turn that into a real change: it shows the summary, and
// its "Yes" button is the one place that calls execute(). execute() refuses
// anything that did not come from prepare(), is not on screen in a
// ConfirmAction, or was not clicked through. The local server adds a second
// lock: it only executes a change it prepared itself, once, within five
// minutes, with exactly the input that was prepared.
import { useLayoutEffect, useState } from "react";
import catalog from "../../spec/actions.json";
import { copy, errorCopy } from "../copy";
import { checked, StageraError, starterFetch } from "./api";

export type ActionInfo = {
  name: string;
  /** The permission an admin grants on Stagera's consent page. */
  capability: string;
  /** Sends email, text or a link to people outside the team. */
  sendsOutside: boolean;
  /** Removes or overwrites something. */
  destructive: boolean;
  /** Files a request that an owner or admin approves in Stagera. */
  needsOwnerApproval: boolean;
};

type CatalogEntry = (typeof catalog.actions)[number];
const BY_NAME = new Map<string, CatalogEntry>(catalog.actions.map((a) => [a.name, a]));

export function describe(name: string): ActionInfo | null {
  const entry = BY_NAME.get(name);
  if (!entry) return null;
  return {
    name: entry.name,
    capability: entry.capability,
    sendsOutside: entry.openWorld,
    destructive: entry.destructive,
    needsOwnerApproval: entry.needsOwnerApproval,
  };
}

/** Inputs for the actions this starter uses. Others take a plain object; see docs/ai-context.md. */
export type KnownActionInputs = {
  "equipment.update": { id: string; daily_rate: number };
  "quote.create": {
    title: string;
    event_id: string;
    client_id?: string;
    notes?: string;
    line_items: {
      description: string;
      item_type: "equipment" | "crew" | "service";
      equipment_id?: string;
      quantity: number;
      unit_price: number;
      rate_type: "per_day";
      factor: number;
    }[];
  };
  "crew.assign": {
    slot_id: string;
    crew_member_id: string;
    allow_conflicts?: boolean;
    double_book_reason?: string;
  };
};

type InputFor<N extends string> = N extends keyof KnownActionInputs ? KnownActionInputs[N] : Record<string, unknown>;

export type Prepared = Readonly<{
  preparedId: string;
  action: string;
  summary: string;
  warnings: readonly string[];
  /** What the change is made to, as Stagera described it. */
  target: Readonly<Record<string, unknown>>;
  /** What will change: recipients, amounts, before and after. */
  changes: Readonly<Record<string, unknown>>;
  details: Readonly<Record<string, unknown>>;
  expiresAt: string;
  info: ActionInfo | null;
}>;

export type ActionResult = { status: number; body: unknown };

export type GateCode = "not_prepared" | "already_used" | "not_shown" | "not_confirmed";

export class ConfirmGateError extends Error {
  constructor(readonly code: GateCode) {
    super(code);
  }
}

// Module-private: nothing outside this file can mark a change as shown or confirmed.
const issued = new WeakSet<Prepared>();
const shown = new WeakSet<Prepared>();
const confirmed = new WeakSet<Prepared>();
const used = new WeakSet<Prepared>();

export async function prepare<N extends string>(name: N, input: InputFor<N>): Promise<Prepared> {
  const response = await starterFetch("/api/actions/prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, input }),
  });
  const body = (await checked(response)) as {
    prepared_id: string;
    action: string;
    expires_at: string;
    preview: Record<string, unknown> | null;
  };
  const record = (value: unknown): Record<string, unknown> =>
    value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const { summary, target, changes, warnings, ...extra } = body?.preview ?? {};
  if (typeof summary !== "string" || !summary.trim() || !body?.prepared_id || body.action !== name) {
    throw new StageraError(502, "invalid_preview", "Stagera did not provide a complete preview. No change was made.");
  }
  if (name === "quote.create") {
    const lines = record(changes).line_items;
    if (!Array.isArray(lines) || !lines.length || lines.some((raw: unknown) => {
      const line = record(raw);
      return typeof line.description !== "string" || !line.description.trim() ||
        !Number.isFinite(line.unit_price) || !Number.isFinite(line.quantity) || !Number.isFinite(line.factor);
    }) || !Number.isFinite(record(extra.amounts).total_amount)) {
      throw new StageraError(502, "invalid_preview", "Stagera did not return complete lines and totals. No draft was created.");
    }
  }
  // Keep all populated preview fields, including recipients, amounts,
  // status transitions and irreversible effects. Some actions add checks.
  const details = Object.fromEntries(Object.entries(extra).filter(([, value]) =>
    value != null && (typeof value !== "object" || Object.keys(value).length > 0),
  ));
  const prepared: Prepared = Object.freeze({
    preparedId: body.prepared_id,
    action: body.action,
    summary,
    warnings: Object.freeze(Array.isArray(warnings) ? warnings.map((w: unknown) => typeof w === "string" ? w : JSON.stringify(w)) : []),
    target: Object.freeze({ ...record(target) }),
    changes: Object.freeze({ ...record(changes) }),
    details: Object.freeze(details),
    expiresAt: body.expires_at,
    info: describe(name),
  });
  issued.add(prepared);
  return prepared;
}

export async function execute(prepared: Prepared): Promise<ActionResult> {
  if (!issued.has(prepared)) throw new ConfirmGateError("not_prepared");
  if (used.has(prepared)) throw new ConfirmGateError("already_used");
  if (!shown.has(prepared)) throw new ConfirmGateError("not_shown");
  if (!confirmed.has(prepared)) throw new ConfirmGateError("not_confirmed");
  used.add(prepared);
  try {
    const response = await starterFetch("/api/actions/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prepared_id: prepared.preparedId }),
    });
    const body = await checked(response);
    if (!body || typeof body !== "object" || "error" in body) throw new Error("Incomplete answer");
    return { status: response.status, body };
  } catch (err) {
    if (err instanceof StageraError && err.status >= 400 && err.status < 500) throw err;
    throw new StageraError(504, "outcome_unknown", copy.errors.outcome_unknown);
  }
}

type Props = {
  prepared: Prepared;
  onDone: (result: ActionResult) => void;
  onCancel: () => void;
  onUncertain?: () => void;
  onRejected?: (message: string) => void;
  onBusy?: (busy: boolean) => void;
};

function label(key: string): string {
  const words = key.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One value from Stagera's preview, always as text (never as HTML). */
function Value({ value, depth = 0 }: { value: unknown; depth?: number }) {
  if (value === null || value === undefined || value === "") return <span className="text-neutral-400">{copy.confirm.none}</span>;
  if (typeof value !== "object") return <span>{String(value)}</span>;
  if (depth >= 3) return <span>{JSON.stringify(value)}</span>;
  if (Array.isArray(value)) {
    return (
      <ul className="space-y-0.5">
        {value.map((item, i) => (
          <li key={i}>
            <Value value={item} depth={depth + 1} />
          </li>
        ))}
      </ul>
    );
  }
  return <Fields record={value as Record<string, unknown>} depth={depth + 1} />;
}

function Fields({ record, depth = 0 }: { record: Readonly<Record<string, unknown>>; depth?: number }) {
  const entries = Object.entries(record);
  if (entries.length === 0) return null;
  return (
    <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-3 gap-y-0.5 text-sm">
      {entries.map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="text-neutral-500">{label(key)}</dt>
          <dd className="min-w-0 break-words text-neutral-900">
            <Value value={value} depth={depth} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Only values returned by Stagera belong in the final review. */
function QuoteChanges({ changes }: { changes: Prepared["changes"] }) {
  const lines = Array.isArray(changes.line_items) ? changes.line_items : [];
  return <>
    {lines.map((raw: unknown, index) => {
      const line = raw as Record<string, unknown>;
      return <div key={index} className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-2 text-sm">
        <strong>{String(line.description)}</strong>
        <span>{String(line.quantity)} × {String(line.factor)} days × {String(line.unit_price)}</span>
      </div>;
    })}
    {typeof changes.notes === "string" && <p className="mt-2 whitespace-pre-wrap">{changes.notes}</p>}
    <details className="my-3">
      <summary className="cursor-pointer text-sm text-blue-700">Full prepared changes</summary>
      <Fields record={changes} />
    </details>
  </>;
}

/** Shows the prepared summary and asks for an explicit yes before anything changes. */
export function ConfirmAction({ prepared, onDone, onCancel, onUncertain, onRejected, onBusy }: Props) {
  const genuine = issued.has(prepared);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  const quote = prepared.action === "quote.create";
  const total = quote ? (prepared.details?.amounts as { total_amount?: number } | undefined)?.total_amount : undefined;

  // Register the committed summary before its buttons can receive a click.
  useLayoutEffect(() => {
    if (!genuine) return;
    shown.add(prepared);
    return () => {
      shown.delete(prepared);
    };
  }, [prepared, genuine]);

  if (!genuine) {
    return (
      <div role="alert" className="border-l-2 border-red-600 bg-red-50 px-3 py-2 text-sm text-red-800">
        {copy.errors.not_prepared}
      </div>
    );
  }

  const yes = () => {
    if (busy || used.has(prepared)) return;
    setBusy(true);
    onBusy?.(true);
    setError(null);
    confirmed.add(prepared);
    execute(prepared).then((result) => {
      onBusy?.(false);
      onDone(result);
    }, (err: unknown) => {
      setBusy(false);
      onBusy?.(false);
      // The change was sent or refused; it cannot be sent again from here.
      setFinished(true);
      const code = err instanceof StageraError || err instanceof ConfirmGateError ? err.code : "unknown";
      const message = errorCopy(code) ?? (err instanceof StageraError ? err.message : copy.unknownError);
      if (code === "outcome_unknown") onUncertain?.();
      else onRejected?.(message);
      setError(message);
    });
  };

  const no = () => {
    used.add(prepared);
    onCancel();
  };

  return (
    <div className="border border-neutral-300 bg-white p-4" role="group" aria-label={copy.confirm.title}>
      <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">{copy.confirm.title}</p>
      <p className="mt-1 text-base font-medium text-neutral-900">{prepared.summary}</p>
      {prepared.warnings.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm text-amber-800">
          {prepared.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      {prepared.info?.sendsOutside && <p className="mt-2 text-sm text-neutral-700">{copy.confirm.sendsOutside}</p>}
      {prepared.info?.needsOwnerApproval && <p className="mt-2 text-sm text-neutral-700">{copy.confirm.needsApproval}</p>}
      {Object.keys(prepared.target).length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">{copy.confirm.on}</p>
          <Fields record={prepared.target} />
        </div>
      )}
      {Object.keys(prepared.changes).length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">{copy.confirm.whatChanges}</p>
          {prepared.action === "quote.create" ? <QuoteChanges changes={prepared.changes} /> : <Fields record={prepared.changes} />}
        </div>
      )}
      {Object.keys(prepared.details).length > 0 && <div className="mt-3"><Fields record={prepared.details} /></div>}
      {typeof total === "number" && <p className="flex justify-between border-t border-slate-200 pt-3 text-lg font-semibold">
        Draft total <span>{total.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
      </p>}
      <p className="mt-2 text-xs text-neutral-500">{copy.confirm.expires}</p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {finished ? (
        <div className="mt-3">
          <button type="button" onClick={onCancel} className="px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-100">
            {copy.confirm.close}
          </button>
        </div>
      ) : (
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={yes}
          disabled={busy || used.has(prepared)}
          className="bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? copy.confirm.working : quote ? "Save draft" : copy.confirm.yes}
        </button>
        <button type="button" onClick={no} disabled={busy} className="px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-100">
          {copy.confirm.no}
        </button>
      </div>
      )}
    </div>
  );
}
