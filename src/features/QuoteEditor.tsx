import type { ReactNode } from "react";
import { ErrorState, Loading } from "../components/States";
import { prepare, type ActionResult } from "../lib/actions";
import { useRead } from "../lib/useRead";
import { useShop } from "../lib/shop";
import type { Stock } from "./Catalog";
import { checkDraftPreview, initialDraft, lineCents, list, money, quoteInput, type Draft, type EventRow, type Line, type Named } from "./draft";
import { QuoteDetail } from "./QuoteDetail";
import { ReviewButton } from "./ReviewButton";

function Item({ line, count, edit, remove }: {
  line: Line;
  count?: number;
  edit: (patch: Partial<Line>) => void;
  remove: () => void;
}) {
  const sample = useShop().mode === "fake";
  const label = line.type === "equipment" ? line.description : line.type === "crew" ? "Labor" : "Service";
  const short = count != null && count < Number(line.quantity);
  return <div className="q-line" role="group" aria-label={label}>
    <div>
      {line.type === "equipment" ? <>
        <strong>{line.description}</strong>
        <small className={short ? "q-warning" : ""}>{count == null ? "Availability unknown" : `${count} available`}
          {short && ` · ${Number(line.quantity) - count} short`}</small>
      </> : <label>{label}
        <input aria-label={label + " description"} required maxLength={500} value={line.description}
          placeholder="Description" onChange={(e) => edit({ description: e.target.value })} />
      </label>}
    </div>
    <label><span>Qty</span><input aria-label={label + " quantity"} type="number" required min="1" max="9999" step="1" inputMode="numeric"
      value={line.quantity} onChange={(e) => edit({ quantity: e.target.value })} /></label>
    <label><span>Days</span><input aria-label={label + " billed days"} type="number" required min="1" max="9999" step="1" inputMode="numeric"
      value={line.days} onChange={(e) => edit({ days: e.target.value })} /></label>
    <label><span>Rate / day</span><input aria-label={label + " daily rate"} type="number" required min="0" max="99999999.99" step="0.01"
      inputMode="decimal" value={line.rate} onChange={(e) => edit({ rate: e.target.value })} /></label>
    <strong><span>Amount</span>{money(lineCents(line) / 100, sample)}</strong>
    <button aria-label={"Remove " + label} className="q-remove" onClick={remove}>×</button>
  </div>;
}

function StockNotes({ draft, stock, fit }: { draft: Draft; stock: Stock; fit?: (line: Line, quantity: number) => void }) {
  const equipment = draft.lines.filter((line) => line.equipmentId);
  if (!equipment.length) return null;
  const unavailable = equipment.some((line) => !stock.counts.has(line.equipmentId ?? ""));
  const shortages = equipment.flatMap((line) => {
    const count = stock.counts.get(line.equipmentId ?? "")?.available_quantity;
    if (count == null || count >= Number(line.quantity)) return [];
    return <div className="q-hint" key={line.key}>
      <div><strong>{line.description} · {Number(line.quantity) - count} short</strong>
        <p>{line.quantity} requested, {count} available for these dates.</p></div>
      {fit && count > 0 && <button onClick={() => fit(line, count)}>Use {count}</button>}
    </div>;
  });
  return <>
    {unavailable && <div className="q-hint">{stock.loading ? "Checking stock" : "Some availability is unknown. Check stock before promising gear."}</div>}
    {shortages}
    {!unavailable && shortages.length === 0 && <p className="q-hint q-clear">All items fit available stock for these dates.</p>}
  </>;
}

type EditorProps = {
  job: EventRow;
  stock: Stock;
  picker: ReactNode;
  draft: Draft;
  setDraft: (draft: Draft, completing?: string) => void;
};

export function QuoteEditor({ job, stock, picker, draft, setDraft }: EditorProps) {
  const shop = useShop();
  const sample = shop.mode === "fake";
  const clients = useRead(() => list<Named>("/clients"), []);
  const clientRows = clients.status === "ready" ? clients.data : [];
  const client = clientRows.find((row) => row.id === draft.clientId);
  const cents = draft.lines.reduce((sum, line) => sum + lineCents(line), 0);
  const valid = Number.isSafeInteger(cents) && draft.lines.every((line) => line.description.trim());
  const allowed = shop.mode !== "hosted" && shop.enabledActions?.includes("quote.create");
  const update = (patch: Partial<Draft>) => setDraft({ ...draft, rejection: undefined, ...patch });
  const changeLine = (line: Line, patch: Partial<Line>) =>
    update({ lines: draft.lines.map((current) => current === line ? { ...current, ...patch } : current) });
  const addService = (type: "crew" | "service") => update({ lines: [...draft.lines, {
    key: crypto.randomUUID(), type, description: "", quantity: "1", days: "1", rate: "",
  }] });
  const uncertain = (id: string) => setDraft({ ...draft, uncertain: true }, id);
  const saved = ({ body }: ActionResult, id: string) => {
    const result = (body as { data?: { id?: string; status?: string; quote_number?: string } })?.data;
    if (!result?.id || result.status !== "draft") return uncertain(id);
    setDraft({ ...draft, saved: { id: result.id, number: result.quote_number ?? job.name } }, id);
  };

  if (draft.saving) return <Loading label="Saving draft" />;

  if (draft.uncertain) return <div className="q-panel q-pad">
    <p role="alert">The draft may have been saved. Check saved quotes in Stagera before trying again.</p>
    <button className="q-button" onClick={() => update({ uncertain: false })}>I checked. Return to editor</button>
  </div>;

  if (draft.saved) return <>
    <div className="q-info" role="status">
      {sample ? "Sample draft" : "Draft"} {draft.saved.number} saved. Nothing was sent.
      <button onClick={() => setDraft(initialDraft(job, [], false))}>Start another draft</button>
    </div>
    <QuoteDetail id={draft.saved.id} />
  </>;

  return <>
    {draft.rejection && <p role="alert" className="q-hint">{draft.rejection}</p>}
    <div className="q-fields">
      <label>Quote title<input required maxLength={500} value={draft.title} onChange={(e) => update({ title: e.target.value })} /></label>
      <label>Client<select value={draft.clientId} aria-label="Client" onChange={(e) => update({ clientId: e.target.value })}>
        <option value="">No client</option>
        {draft.clientId && !client && <option value={draft.clientId}>Linked client · {draft.clientId}</option>}
        {clientRows.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></label>
    </div>
    {clients.status === "loading" && <Loading label="Loading clients" />}
    {clients.status === "error" && <ErrorState error={clients.error} onRetry={clients.reload} />}
    <div className="q-panel q-work">
      {picker}
      <section id="editor" aria-label="Quote editor">
        <div className="q-head"><h2>Quote items ({draft.lines.length})</h2>
          <div className="q-links">
            <button disabled={draft.lines.length >= 250} onClick={() => addService("crew")}>+ Labor</button>
            <button disabled={draft.lines.length >= 250} onClick={() => addService("service")}>+ Service</button>
            <a className="q-mobile" href="#picker">Add gear ↓</a>
          </div>
        </div>
        <div className="q-line q-columns" aria-hidden="true"><span>Equipment or service</span><span>Qty</span><span>Days</span><span>Rate / day</span><span>Amount</span></div>
        {draft.lines.length === 0 && <p className="q-pad">Add gear, labor or a service to start your quote.</p>}
        {draft.lines.map((line) => <Item key={line.key} line={line}
          count={line.equipmentId ? stock.counts.get(line.equipmentId)?.available_quantity : undefined}
          edit={(patch) => changeLine(line, patch)}
          remove={() => update({ lines: draft.lines.filter((row) => row !== line) })} />)}
        <div className="q-pad">
          {!valid ? <p className="q-warning" role="alert">Add descriptions, whole quantities and days, and rates with up to two decimals.</p> :
            <StockNotes draft={draft} stock={stock} fit={(line, quantity) => changeLine(line, { quantity: String(quantity) })} />}
          {draft.lines.length >= 250 && <p>Each draft can have up to 250 lines.</p>}
          <div className="q-summary">
            <label>Notes<textarea value={draft.notes} maxLength={20000} rows={3} placeholder="Rental details or services"
              onChange={(e) => update({ notes: e.target.value })} /></label>
            <div className="q-totals">
              <div>Subtotal <span>{money(cents / 100, sample)}</span></div>
              <div className="q-total">Total before tax <span>{money(cents / 100, sample)}</span></div>
              {allowed ? <ReviewButton label="Review draft" disabled={!valid || !draft.title.trim() || !draft.lines.length || stock.loading}
                request={async () => {
                  const input = quoteInput(job.id, draft);
                  const preview = await prepare("quote.create", input);
                  checkDraftPreview(preview, input);
                  return preview;
                }}
                onStart={(saving) => update({ saving })}
                onRejected={(rejection, id) => setDraft({ ...draft, rejection }, id)}
                onDone={saved} onUncertain={uncertain}>
                <div className="q-pad">
                  <h2>{job.name} · {client?.name ?? (draft.clientId || "No client")}</h2>
                  <p>{sample ? "Save a sample draft for this demo." : "Create a new draft in Stagera."} Nothing is sent. This app does not request a gear hold.</p>
                  <StockNotes draft={draft} stock={stock} />
                </div>
              </ReviewButton> : <p className="q-warning">Saving is off. The shop owner can enable quote.create.</p>}
            </div>
          </div>
        </div>
      </section>
    </div>
    <p className="q-foot">Quantity × billed days × daily rate. {sample ? "Sample prices in USD." : "Prices in the shop’s currency."} Unsaved edits clear on reload.</p>
  </>;
}
