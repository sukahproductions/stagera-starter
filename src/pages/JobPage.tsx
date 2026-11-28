// Job: one job's schedule, crew and gear, and one real change behind the
// confirm step (assign a crew member to an open spot: src/components/AssignCrew.tsx).
// Reads: GET /events/{id}, GET /shift_role_slots?event_id=, and
// GET /equipment_reservations?event_id=&expand=equipment.
import { useState } from "react";
import type { Job, Reservation, SlotsForJob } from "../api/shapes";
import { AssignCrew } from "../components/AssignCrew";
import { Empty, ErrorState, Loading, SectionTitle } from "../components/States";
import { copy } from "../copy";
import { readAllPages, stageraGet, stageraGetAs } from "../lib/api";
import { clockTime, dayLabel, wallTime } from "../lib/dates";
import { Link } from "../lib/router";
import { useShop } from "../lib/shop";
import { useRead } from "../lib/useRead";

type Page<T> = { data: T[]; pagination?: { next_cursor?: string | null; has_more?: boolean } };

async function loadJob(id: string) {
  const [job, slots, gear] = await Promise.all([
    stageraGet("/events/{id}", { params: { id } }),
    stageraGetAs<SlotsForJob>("/shift_role_slots", { query: { event_id: id } }),
    readAllPages((cursor) =>
      stageraGetAs<Page<Reservation>>("/equipment_reservations", {
        query: { event_id: id, expand: "equipment", limit: 100, cursor },
      }),
    ),
  ]);
  return { job: (job as { data: Job }).data, slots: slots.data, gear };
}

function ScheduleRow({ label, day, from, to }: { label: string; day: string | null | undefined; from?: string | null; to?: string | null }) {
  const start = wallTime(from);
  const end = wallTime(to);
  if (!day && !start) return null;
  const when = [dayLabel(day), start && end ? `${start} to ${end}` : start].filter(Boolean).join(" ");
  return (
    <li className="flex gap-3 border-b border-neutral-100 px-4 py-2 text-sm">
      <span className="w-24 shrink-0 text-neutral-500">{label}</span>
      <span className="text-neutral-900">{when}</span>
    </li>
  );
}

export function JobPage({ id }: { id: string }) {
  const shop = useShop();
  const [notice, setNotice] = useState<string | null>(null);
  const read = useRead(() => loadJob(id), [id]);

  let body;
  if (read.status === "loading") body = <Loading label={copy.job.loading} />;
  else if (read.status === "error") body = <ErrorState error={read.error} onRetry={read.reload} />;
  else {
    const { job, slots, gear } = read.data;
    const live = slots.filter((slot) => slot.status !== "cancelled");
    body = (
      <div>
        <div className="px-4 pt-4">
          <h1 className="text-lg font-semibold text-neutral-900">{job.name}</h1>
          <p className="text-sm text-neutral-500">{[job.event_number, job.status_label, job.venue].filter(Boolean).join(" . ")}</p>
        </div>

        <SectionTitle>{copy.job.schedule}</SectionTitle>
        <ul>
          <ScheduleRow label={copy.job.loadIn} day={job.load_in_date} from={job.load_in_start_time} to={job.load_in_end_time} />
          <ScheduleRow label={copy.job.show} day={job.event_date ?? job.start_date} from={job.event_start_time} to={job.event_end_time} />
          <ScheduleRow label={copy.job.loadOut} day={job.load_out_date} from={job.load_out_start_time} to={job.load_out_end_time} />
        </ul>

        <SectionTitle>{copy.job.crew}</SectionTitle>
        {live.length === 0 ? (
          <Empty label={copy.job.noCrew} />
        ) : (
          <ul>
            {live.map((slot) => (
              <li key={slot.id} className="border-b border-neutral-100 px-4 py-2 text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium text-neutral-900">{slot.role_name}</span>
                  <span className="text-neutral-500">{clockTime(slot.call_time, shop.timezone) ?? copy.today.noCall}</span>
                </div>
                {slot.candidates.map((c) => (
                  <p key={c.candidate_id} className="text-neutral-900">
                    {c.crew_member.name}
                    {c.status !== "confirmed" && <span className="text-neutral-500"> ({c.status})</span>}
                  </p>
                ))}
                {slot.is_open && (
                  <div className="mt-1 flex items-center gap-3">
                    <span className="text-[var(--accent)]">{copy.job.open(slot.open_positions)}</span>
                    <AssignCrew
                      slot={slot}
                      onAssigned={() => {
                        setNotice(copy.job.assigned);
                        read.reload();
                      }}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <SectionTitle>{copy.job.gear}</SectionTitle>
        {gear.length === 0 ? (
          <Empty label={copy.job.noGear} />
        ) : (
          <ul>
            {gear.map((row) => (
              <li key={row.id} className="flex justify-between gap-3 border-b border-neutral-100 px-4 py-2 text-sm">
                <span className="text-neutral-900">{row.equipment?.name ?? row.equipment_id}</span>
                <span className="text-neutral-500">
                  {copy.job.qty(row.quantity)} {row.reservation_status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="px-4 pt-3">
        <Link to="/" className="text-sm text-neutral-500 hover:text-neutral-900">
          {copy.job.back}
        </Link>
      </div>
      {notice && (
        <p role="status" className="mx-4 mt-3 border-l-2 border-[var(--accent)] bg-neutral-50 px-3 py-2 text-sm text-neutral-900">
          {notice}
        </p>
      )}
      {body}
    </div>
  );
}
