// Today: the jobs with crew calls today and tomorrow, their first call time
// and who is booked. One read: GET /shift_role_slots for the two days.
import type { Slot, SlotEvent, SlotRange } from "../api/shapes";
import { Empty, ErrorState, Loading, SectionTitle } from "../components/States";
import { copy } from "../copy";
import { canView } from "../lib/access";
import { stageraGetAs } from "../lib/api";
import { addDays, clockTime, dayIn, dayLabel } from "../lib/dates";
import { Link } from "../lib/router";
import { useShop } from "../lib/shop";
import { useRead } from "../lib/useRead";

type JobDay = { event: SlotEvent; slots: Slot[]; firstCall: string | null; open: number };

function groupByJob(range: SlotRange, day: string): JobDay[] {
  const byEvent = new Map<string, JobDay>();
  for (const slot of range.data) {
    if (slot.shift_date !== day || slot.status === "cancelled") continue;
    const event = range.events.find((e) => e.id === slot.event_id);
    if (!event) continue;
    const entry = byEvent.get(event.id) ?? { event, slots: [], firstCall: null, open: 0 };
    entry.slots.push(slot);
    entry.open += slot.open_positions;
    if (slot.call_time && (!entry.firstCall || Date.parse(slot.call_time) < Date.parse(entry.firstCall))) entry.firstCall = slot.call_time;
    byEvent.set(event.id, entry);
  }
  return [...byEvent.values()].sort((a, b) =>
    a.firstCall === b.firstCall ? 0 : !a.firstCall ? 1 : !b.firstCall ? -1 : Date.parse(a.firstCall) - Date.parse(b.firstCall));
}

function JobRow({ job, timeZone }: { job: JobDay; timeZone: string }) {
  const shop = useShop();
  const people = job.slots.flatMap((slot) =>
    slot.candidates.map((c) => ({ key: `${slot.id}-${c.candidate_id}`, role: slot.role_name, name: c.crew_member.name, status: c.status })),
  );
  return (
    <li className="border-b border-neutral-100 px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        {canView(shop, "job") ? (
          <Link to={`/jobs/${job.event.id}`} className="starter-link">{job.event.name}</Link>
        ) : <strong>{job.event.name}</strong>}
        <span className="shrink-0 text-sm text-neutral-700">
          {job.firstCall ? `${copy.today.firstCall} ${clockTime(job.firstCall, timeZone) ?? ""}` : copy.today.noCall}
        </span>
      </div>
      {job.event.venue && <p className="text-sm text-neutral-500">{job.event.venue}</p>}
      <ul className="mt-1 space-y-0.5 text-sm">
        {people.length === 0 && <li className="text-neutral-500">{copy.today.nobodyYet}</li>}
        {people.map((p) => (
          <li key={p.key} className="flex gap-2">
            <span className="w-28 shrink-0 text-neutral-500">{p.role}</span>
            <span className="text-neutral-900">{p.name}</span>
            {p.status !== "confirmed" && <span className="text-neutral-500">({p.status})</span>}
          </li>
        ))}
      </ul>
      {job.open > 0 && <p className="mt-1 text-sm text-[var(--accent)]">{copy.today.openSpots(job.open)}</p>}
    </li>
  );
}

export function TodayPage() {
  const shop = useShop();
  const today = dayIn(shop.timezone, shop.now());
  const tomorrow = addDays(today, 1);
  const read = useRead(
    () => stageraGetAs<SlotRange>("/shift_role_slots", { query: { start_date: today, end_date: tomorrow } }),
    [today, tomorrow],
  );

  if (read.status === "loading") return <Loading label={copy.today.loading} />;
  if (read.status === "error") return <ErrorState error={read.error} onRetry={read.reload} />;

  const days = [
    { day: today, heading: copy.today.todayHeading, jobs: groupByJob(read.data, today) },
    { day: tomorrow, heading: copy.today.tomorrowHeading, jobs: groupByJob(read.data, tomorrow) },
  ];
  if (days.every((d) => d.jobs.length === 0)) return <Empty label={copy.today.empty} />;

  return (
    <>
      <h1 className="starter-title">{copy.topBar.today}</h1>
      <div className="starter-surface">
        {days.map(({ day, heading, jobs }) => (
          <section key={day}>
            <SectionTitle>{heading}</SectionTitle>
            <p className="px-4 pt-1 text-xs text-neutral-500">{dayLabel(day)}</p>
            {jobs.length === 0 ? <Empty label={copy.today.emptyDay} /> : <ul>{jobs.map((job) => <JobRow key={job.event.id} job={job} timeZone={shop.timezone} />)}</ul>}
          </section>
        ))}
      </div>
    </>
  );
}
