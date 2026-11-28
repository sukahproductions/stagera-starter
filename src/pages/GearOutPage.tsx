// Gear out: everything checked out right now and when it is due back, soonest
// first. Read: GET /equipment_reservations?status=checked_out&expand=equipment,event.
import type { Reservation } from "../api/shapes";
import { Empty, ErrorState, Loading } from "../components/States";
import { copy } from "../copy";
import { readAllPages, stageraGetAs } from "../lib/api";
import { datePart, dayIn, dayLabel } from "../lib/dates";
import { Link } from "../lib/router";
import { useShop } from "../lib/shop";
import { useRead } from "../lib/useRead";

type Page = { data: Reservation[]; pagination?: { next_cursor?: string | null; has_more?: boolean } };

function loadGearOut(): Promise<Reservation[]> {
  return readAllPages((cursor) =>
    stageraGetAs<Page>("/equipment_reservations", {
      query: { status: "checked_out", expand: "equipment,event", limit: 100, cursor },
    }),
  );
}

export function GearOutPage() {
  const shop = useShop();
  const today = dayIn(shop.timezone, shop.now());
  const read = useRead(loadGearOut, []);

  if (read.status === "loading") return <Loading label={copy.gear.loading} />;
  if (read.status === "error") return <ErrorState error={read.error} onRetry={read.reload} />;
  if (read.data.length === 0) return <Empty label={copy.gear.empty} />;

  const rows = [...read.data].sort((a, b) => (datePart(a.end_date) ?? "~").localeCompare(datePart(b.end_date) ?? "~"));

  return (
    <div>
      <h1 className="px-4 pt-4 text-lg font-semibold text-neutral-900">{copy.gear.title}</h1>
      <ul className="mt-2">
        {rows.map((row) => {
          const due = datePart(row.end_date);
          const overdue = due !== null && due < today;
          return (
            <li key={row.id} className="flex items-baseline justify-between gap-3 border-b border-neutral-100 px-4 py-2 text-sm">
              <div>
                <span className="font-medium text-neutral-900">{row.equipment?.name ?? row.equipment_id}</span>
                <span className="ml-2 text-neutral-500">{copy.job.qty(row.quantity)}</span>
                {row.event && (
                  <p>
                    <Link to={`/jobs/${row.event.id}`} className="text-neutral-500 hover:text-[var(--accent)]">
                      {row.event.name}
                    </Link>
                  </p>
                )}
              </div>
              <div className="shrink-0 text-right">
                <span className="text-neutral-700">{due ? `${copy.gear.due} ${dayLabel(due) ?? due}` : copy.gear.noDate}</span>
                {overdue && <p className="font-medium text-red-700">{copy.gear.overdue}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
