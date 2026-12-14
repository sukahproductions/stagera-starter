// Each section loads separately. A denied warehouse read cannot hide the schedule.
import { useState } from "react";
import type { Job, Reservation, SlotsForJob } from "../api/shapes";
import { AssignCrew } from "../components/AssignCrew";
import { PagedList } from "../components/PagedList";
import { Empty, ErrorState, Loading, SectionTitle } from "../components/States";
import { copy } from "../copy";
import { jobSections } from "../extensions";
import { canView } from "../lib/access";
import { readAllPages, stageraGet, stageraGetAs, type CursorPage } from "../lib/api";
import { clockTime, dayLabel, wallTime } from "../lib/dates";
import { Link } from "../lib/router";
import { useShop } from "../lib/shop";
import { useRead } from "../lib/useRead";
import { QuoteLink } from "./JobsPage";

function Client({ id }: { id: string }) {
  const read = useRead(() => stageraGet("/clients/{id}", { params: { id } }), [id]);
  if (read.status === "loading") return <Loading label={copy.clients.loading} />;
  if (read.status === "error") return <ErrorState error={read.error} onRetry={read.reload} />;
  const client = read.data.data;
  return (
    <section>
      <SectionTitle>{copy.job.client}</SectionTitle>
      <div className="px-4 py-3">
        <strong>{client.name || copy.clients.untitled}</strong>
        <p>{[client.email, client.phone].filter(Boolean).join(" · ")}</p>
      </div>
    </section>
  );
}

function SavedQuotes({ id }: { id: string }) {
  // GET /quotes has no event_id filter. Keep paging explicit to avoid downloading
  // a shop's entire sales history each time someone opens a job.
  return (
    <section>
      <SectionTitle>{copy.job.savedQuotes}</SectionTitle>
      <PagedList
        load={(cursor) => stageraGet("/quotes", { query: { limit: 100, cursor } })}
        loading={copy.job.loadingQuotes}
        empty={copy.job.emptyQuotes}
      >
        {(rows) => {
          const matches = rows.filter((quote) => quote.event_id === id);
          if (!matches.length) return <Empty label={copy.job.unmatchedQuotes} />;
          return (
            <ul>
              {matches.map((quote, i) => {
                const title = [quote.quote_number, quote.title].filter(Boolean).join(" · ") || copy.job.untitledQuote;
                return (
                  <li key={quote.id ?? i} className="flex justify-between gap-4 border-b border-neutral-100 px-4 py-3">
                    {quote.id ? <Link className="starter-link" to={`/quotes?quote_id=${encodeURIComponent(quote.id)}`}>{title}</Link> : title}
                    <span>{quote.status?.replaceAll("_", " ")}</span>
                  </li>
                );
              })}
            </ul>
          );
        }}
      </PagedList>
    </section>
  );
}

function Schedule({ job }: { job: Job }) {
  const entries = [
    [copy.job.loadIn, job.load_in_date, job.load_in_start_time, job.load_in_end_time],
    [copy.job.show, job.event_date ?? job.start_date, job.event_start_time, job.event_end_time],
    [copy.job.loadOut, job.load_out_date, job.load_out_start_time, job.load_out_end_time],
  ].filter(([, day, from]) => day || from);
  if (!entries.length) return <Empty label={copy.job.noSchedule} />;
  return (
    <ul>
      {entries.map(([label, day, from, to]) => (
        <li key={label} className="flex gap-3 border-b border-neutral-100 px-4 py-3">
          <span className="w-24 shrink-0 text-neutral-600">{label}</span>
          <span>{[dayLabel(day), [wallTime(from), wallTime(to)].filter(Boolean).join(" to ")].filter(Boolean).join(" ")}</span>
        </li>
      ))}
    </ul>
  );
}

function Crew({ id }: { id: string }) {
  const shop = useShop();
  const [assigned, setAssigned] = useState(false);
  const read = useRead(() => stageraGetAs<SlotsForJob>("/shift_role_slots", { query: { event_id: id } }), [id]);
  const slots = read.status === "ready" ? read.data.data.filter((slot) => slot.status !== "cancelled") : [];
  return (
    <>
      <SectionTitle>{copy.job.crew}</SectionTitle>
      {assigned && <p role="status" className="px-4 py-3 text-[var(--ok)]">{copy.job.assigned}</p>}
      {read.status === "loading" && <Loading label={copy.job.loading} />}
      {read.status === "error" && <ErrorState error={read.error} onRetry={read.reload} />}
      {read.status === "ready" && !slots.length && <Empty label={copy.job.noCrew} />}
      <ul>
        {slots.map((slot) => (
          <li key={slot.id} className="border-b border-neutral-100 px-4 py-3">
            <div className="flex justify-between gap-3">
              <strong>{slot.role_name}</strong>
              <span>{clockTime(slot.call_time, shop.timezone) ?? copy.today.noCall}</span>
            </div>
            {slot.candidates.map((c) => (
              <p key={c.candidate_id}>
                {c.crew_member.name}
                {c.status !== "confirmed" && <span className="text-neutral-600"> ({c.status})</span>}
              </p>
            ))}
            {slot.is_open && (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span>{copy.job.open(slot.open_positions)}</span>
                <AssignCrew slot={slot} onAssigned={() => { setAssigned(true); read.reload(); }} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function Equipment({ id }: { id: string }) {
  const shop = useShop();
  const expand = shop.mode === "hosted" ? undefined : "equipment";
  const read = useRead(() => readAllPages((cursor) =>
    stageraGetAs<CursorPage<Reservation>>("/equipment_reservations", {
      query: { event_id: id, expand, limit: 100, cursor },
    })), [id, expand]);
  return (
    <>
      <SectionTitle>{copy.job.gear}</SectionTitle>
      {read.status === "loading" && <Loading label={copy.gear.loading} />}
      {read.status === "error" && <ErrorState error={read.error} onRetry={read.reload} />}
      {read.status === "ready" && (read.data.length === 0 ? <Empty label={copy.job.noGear} /> : (
        <ul>
          {read.data.map((row) => (
            <li key={row.id} className="flex justify-between gap-3 border-b border-neutral-100 px-4 py-3">
              <span className="break-all">{row.equipment?.name ?? row.equipment_id}</span>
              <span className="text-neutral-600">{copy.job.qty(row.quantity)} {row.reservation_status?.replaceAll("_", " ")}</span>
            </li>
          ))}
        </ul>
      ))}
    </>
  );
}

export function JobPage({ id }: { id: string }) {
  const shop = useShop();
  const read = useRead(() => stageraGet("/events/{id}", { params: { id } }), [id]);
  const job = read.status === "ready" ? read.data.data : null;
  return (
    <>
      <div className="mt-6"><Link to="/jobs" className="starter-link">{copy.job.back}</Link></div>
      {read.status === "loading" && <Loading label={copy.job.loading} />}
      {read.status === "error" && <ErrorState error={read.error} onRetry={read.reload} />}
      {job && (
        <>
          <div className="starter-heading">
            <div>
              <h1 className="starter-title">{job.name}</h1>
              <p>{[job.event_number, job.status_label, job.venue].filter(Boolean).join(" · ")}</p>
            </div>
            {canView(shop, "pullSheets") && (
              <Link className="starter-button" to={`/pull-sheets?event_id=${encodeURIComponent(id)}`}>{copy.pull.title}</Link>
            )}
            {canView(shop, "quotes") && <QuoteLink id={id} name={job.name || copy.jobs.untitled} />}
          </div>
          <div className="starter-surface pb-4">
            {job.client_id && canView(shop, "clients") && <Client id={job.client_id} />}
            <SectionTitle>{copy.job.schedule}</SectionTitle>
            <Schedule job={job} />
            {canView(shop, "quotes") && <SavedQuotes key={`quotes-${id}`} id={id} />}
            {canView(shop, "today") && <Crew key={`crew-${id}`} id={id} />}
            {canView(shop, "gear") && <Equipment id={id} />}
            {jobSections.filter((section) => section.visible(shop, job)).map(({ id: sectionId, title, component: Section }) => (
              <section key={sectionId}>
                <SectionTitle>{title}</SectionTitle>
                <div className="break-words px-4 py-3"><Section job={job} /></div>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}
