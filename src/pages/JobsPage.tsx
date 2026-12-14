import { useState } from "react";
import type { Job } from "../api/shapes";
import { NewJob } from "../components/NewJob";
import { PagedList } from "../components/PagedList";
import { Empty } from "../components/States";
import { copy } from "../copy";
import { canView } from "../lib/access";
import { stageraGet } from "../lib/api";
import { dayLabel } from "../lib/dates";
import { Link } from "../lib/router";
import { useShop } from "../lib/shop";

export function QuoteLink({ id, name }: { id: string; name: string }) {
  if (useShop().mode === "hosted") return null;
  return (
    <Link className="starter-button" label={copy.jobs.openFor(name)} to={`/quotes?event_id=${encodeURIComponent(id)}`}>
      {copy.jobs.openQuote} <span aria-hidden="true">→</span>
    </Link>
  );
}

function JobRow({ job }: { job: Job }) {
  const shop = useShop();
  const title = job.name || copy.jobs.untitled;
  const from = dayLabel(job.start_date ?? job.event_date);
  const to = dayLabel(job.end_date);
  const dates = from && to && from !== to ? `${from} to ${to}` : from || to;
  return (
    <li className="starter-row">
      <div className="starter-lead">
        <h2>
          {job.id && canView(shop, "job")
            ? <Link to={`/jobs/${encodeURIComponent(job.id)}`}>{title}</Link>
            : title}
        </h2>
        <p>{[job.venue, dates].filter(Boolean).join(" · ")}</p>
      </div>
      {job.event_number && <div><strong>{job.event_number}</strong><p>{copy.jobs.jobNumber}</p></div>}
      {job.status && <div><strong>{job.status_label || job.status.replaceAll("_", " ")}</strong><p>{copy.jobs.status}</p></div>}
      {job.id && canView(shop, "inventory") && (
        <Link className="starter-link" to={`/inventory?event_id=${encodeURIComponent(job.id)}`}>{copy.jobs.availability}</Link>
      )}
      {job.id && canView(shop, "quotes") && <QuoteLink id={job.id} name={title} />}
    </li>
  );
}

export function JobsPage() {
  const shop = useShop();
  const canCreate = shop.mode !== "hosted" && shop.enabledActions?.includes("event.create");
  const [creating, setCreating] = useState(false);
  const [saved, setSaved] = useState<{ id?: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState("");
  return (
    <>
      <div className="starter-heading">
        <h1 className="starter-title">{copy.jobs.title}</h1>
        <input
          type="search" className="starter-input" aria-label={copy.jobs.filter} placeholder={copy.jobs.filter}
          value={filter} onChange={(event) => setFilter(event.target.value)}
        />
        {canCreate && !creating && (
          <button type="button" className="starter-button starter-primary" onClick={() => { setSaved(null); setCreating(true); }}>
            {copy.jobs.create}
          </button>
        )}
      </div>
      {canCreate && creating && (
        <NewJob close={() => setCreating(false)} created={(id) => {
          setCreating(false);
          setFilter("");
          setSaved({ id });
          setRevision((value) => value + 1);
        }} />
      )}
      {saved && (
        <p className="mb-4" role="status">
          {copy.jobs.saved} {saved.id && canView(shop, "quotes") && (
            <Link className="starter-link" to={`/quotes?event_id=${encodeURIComponent(saved.id)}`}>{copy.jobs.openQuote}</Link>
          )}
        </p>
      )}
      <div className="starter-surface">
        <PagedList
          key={revision}
          load={(cursor) => stageraGet("/events", { query: { limit: 25, cursor } })}
          loading={copy.jobs.loading}
          empty={copy.jobs.empty}
        >
          {(jobs) => {
            const matches = jobs.filter((job) => (job.name || copy.jobs.untitled).toLowerCase().includes(filter.trim().toLowerCase()));
            return matches.length ? <ul>{matches.map((job, i) => <JobRow key={job.id ?? i} job={job} />)}</ul>
              : <Empty label={copy.jobs.noMatch} />;
          }}
        </PagedList>
      </div>
    </>
  );
}
