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
import { useEffect, useState } from "react";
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
    preview: { summary?: unknown; warnings?: unknown; target?: unknown; changes?: unknown } | null;
  };
  const record = (value: unknown): Record<string, unknown> =>
    value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const warnings = Array.isArray(body.preview?.warnings)
    ? body.preview.warnings.filter((w): w is string => typeof w === "string")
    : [];
  const prepared: Prepared = Object.freeze({
    preparedId: body.prepared_id,
    action: body.action,
    summary: typeof body.preview?.summary === "string" ? body.preview.summary : name,
    warnings: Object.freeze(warnings),
    target: Object.freeze({ ...record(body.preview?.target) }),
    changes: Object.freeze({ ...record(body.preview?.changes) }),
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
  const response = await starterFetch("/api/actions/execute", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prepared_id: prepared.preparedId }),
  });
  const body = await checked(response);
  return { status: response.status, body };
}

type Props = {
  prepared: Prepared;
  onDone: (result: ActionResult) => void;
  onCancel: () => void;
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

/** Shows the prepared summary and asks for an explicit yes before anything changes. */
export function ConfirmAction({ prepared, onDone, onCancel }: Props) {
  const genuine = issued.has(prepared);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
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
    if (busy) return;
    setBusy(true);
    setError(null);
    confirmed.add(prepared);
    execute(prepared).then(onDone, (err: unknown) => {
      setBusy(false);
      // The change was sent or refused; it cannot be sent again from here.
      setFinished(true);
      const code = err instanceof StageraError || err instanceof ConfirmGateError ? err.code : "unknown";
      setError(errorCopy(code) ?? (err instanceof StageraError ? err.message : copy.unknownError));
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
          <Fields record={prepared.changes} />
        </div>
      )}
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
          {busy ? copy.confirm.working : copy.confirm.yes}
        </button>
        <button type="button" onClick={no} disabled={busy} className="px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-100">
          {copy.confirm.no}
        </button>
      </div>
      )}
    </div>
  );
}
