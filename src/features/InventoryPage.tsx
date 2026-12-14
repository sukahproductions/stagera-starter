import { useState } from "react";
import { Empty, ErrorState, Loading } from "../components/States";
import { canView } from "../lib/access";
import { stageraGetAs } from "../lib/api";
import { dayIn } from "../lib/dates";
import { Link } from "../lib/router";
import { useShop } from "../lib/shop";
import { useRead } from "../lib/useRead";
import { Catalog, type Stock } from "./Catalog";
import { useDraft, useJobDraft } from "./DraftProvider";
import { QuoteEditor } from "./QuoteEditor";
import { daysIn, equipmentLine, list, rentalWindow, type Availability, type Equipment, type EventRow, type Named } from "./draft";
import "./quotes.css";

export function InventoryPage() {
  const shop = useShop();
  if (shop.mode === "hosted" && !shop.me?.scopes.includes("equipment:read")) {
    return <Empty label="Your role cannot see inventory." />;
  }
  return <div className="q-app">
    <div className="q-title"><h1>Inventory</h1></div>
    <Workspace />
  </div>;
}

// The same window drives both the inventory view and the draft's picker.
// A denied event or category read should not take down availability.
export function Workspace({ editor = false }: { editor?: boolean }) {
  const shop = useShop();
  const { eventId, select } = useDraft();
  const hosted = shop.mode === "hosted";
  const prices = !hosted || shop.me?.sees_prices === true;
  const events = !hosted || !!shop.me?.scopes.includes("events:read");
  const jobs = useRead(() => events ? list<EventRow>("/events") : Promise.resolve([]), [events]);
  const equipment = useRead(() => prices ? list<Equipment>("/equipment") : Promise.resolve([]), [prices]);
  const categories = useRead(() => prices ? list<Named>("/equipment_categories") : Promise.resolve([]), [prices]);
  const today = dayIn(shop.timezone, shop.now());
  const [custom, setCustom] = useState({ start: today, end: today });
  const options = jobs.status === "ready" ? jobs.data : [];
  const job = eventId ? options.find((row) => row.id === eventId) : options[0];
  const dates = job ? rentalWindow(job) : custom;
  const days = daysIn(dates);
  const valid = days >= 1 && days <= 365;
  const check = valid && jobs.status !== "loading" && (!editor || !!job);
  const availability = useRead(async () => {
    const counts = new Map<string, Availability>();
    if (check) {
      const result = await stageraGetAs<{ data: Availability[] }>("/equipment_availability", { query: dates });
      for (const row of result.data) {
        if (Number.isInteger(row.available_quantity) && row.available_quantity >= 0) counts.set(row.equipment_id, row);
      }
    }
    return counts;
  }, [dates.start, dates.end, check]);

  if (jobs.status === "loading" || equipment.status === "loading") return <Loading label="Loading jobs and gear" />;
  const counts = availability.status === "ready" ? availability.data : new Map<string, Availability>();
  const stock: Stock = {
    equipment: equipment.status === "ready" && prices ? equipment.data :
      Array.from(counts.values(), (row) => ({ id: row.equipment_id, name: row.name })),
    categories: categories.status === "ready" ? categories.data : [],
    counts, loading: availability.status === "loading",
    error: availability.status === "error" ? availability.error : undefined,
    retry: availability.reload, reloadCatalog: equipment.reload,
  };
  return <>
    {jobs.status === "error" && <ErrorState error={jobs.error} onRetry={jobs.reload} />}
    {equipment.status === "error" && <ErrorState error={equipment.error} onRetry={equipment.reload} />}
    {categories.status === "error" && <div className="q-info">Category filters unavailable. <button onClick={categories.reload}>Retry categories</button></div>}
    {options.length > 0 && <div className="q-context">
      <div>
        <label className="q-job">{editor ? "Draft quote" : "Rental window"}
          <select value={job?.id ?? ""} aria-label="Switch job and rental window" onChange={(e) => select(e.target.value)}>
            {!job && <option disabled value="">Select another job</option>}
            {options.map((row) => <option key={row.id} value={row.id}>{row.name} {row.event_number ?? ""}</option>)}
          </select>
        </label>
        {job && <small>{job.venue && job.venue + " · "}{dates.start} to {dates.end} UTC{valid && ` · ${days} rental day${days === 1 ? "" : "s"}`}</small>}
      </div>
      {!editor && !hosted && job && canView(shop, "quotes") &&
        <Link className="q-button" to={"/quotes?event_id=" + encodeURIComponent(job.id)}>Open quote</Link>}
    </div>}
    {!job && editor && jobs.status === "ready" && <Empty label={options.length ? "This job is unavailable. Choose another job." : "Add a job to start a draft."} />}
    {!job && !editor && <div className="q-filters">
      <label>From (UTC) <input type="date" value={custom.start} onChange={(e) => setCustom({ ...custom, start: e.target.value })} /></label>
      <label>Through (UTC) <input type="date" value={custom.end} onChange={(e) => setCustom({ ...custom, end: e.target.value })} /></label>
    </div>}
    {!valid && <div className="q-info">Availability needs a valid rental window of up to 365 days.</div>}
    {job && job.tracking_only && editor ? <Empty label="This job is for tracking only." /> :
      job && !hosted && canView(shop, "quotes") && !job.tracking_only && equipment.status === "ready" ?
        <WorkingCatalog key={job.id} job={job} stock={stock} editor={editor} /> :
        !editor && <Catalog stock={stock} prices={prices && equipment.status === "ready"} />}
    {!editor && <p className="q-foot">Availability includes reservations and holds for the entire window. A question mark means the count is unavailable.</p>}
  </>;
}

function WorkingCatalog({ job, stock, editor }: { job: EventRow; stock: Stock; editor: boolean }) {
  const { draft, setDraft } = useJobDraft(job, stock.equipment);
  const add = (item: Equipment) => {
    const existing = draft.lines.find((line) => line.equipmentId === item.id);
    const lines = existing ?
      draft.lines.map((line) => line === existing ? { ...line, quantity: String(Number(line.quantity || 0) + 1) } : line) :
      [...draft.lines, equipmentLine(item, daysIn(rentalWindow(job)))];
    setDraft({ ...draft, lines });
  };
  const locked = draft.saving || draft.saved || draft.uncertain;
  const picker = <Catalog stock={stock} prices draft={draft} add={locked ? undefined : add} compact={editor} />;
  return editor ? <QuoteEditor job={job} stock={stock} picker={picker} draft={draft} setDraft={setDraft} /> : picker;
}
