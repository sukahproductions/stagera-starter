// Gear out: everything checked out right now and when it is due back, soonest
// first. Read: GET /equipment_reservations?status=checked_out&expand=equipment,event.
import type { Reservation } from "../api/shapes";
import { Empty, ErrorState, Loading } from "../components/States";
import { copy } from "../copy";
import { canView } from "../lib/access";
import { readAllPages, stageraGetAs } from "../lib/api";
import { reservationDay, dayIn, dayLabel } from "../lib/dates";
import { Link } from "../lib/router";
import { useShop } from "../lib/shop";
import { useRead } from "../lib/useRead";

type Page = { data: Reservation[]; pagination?: { next_cursor?: string | null; has_more?: boolean } };

function loadGearOut(hosted: boolean): Promise<Reservation[]> {
  return readAllPages((cursor) =>
    stageraGetAs<Page>("/equipment_reservations", {
      query: { status: "checked_out", expand: hosted ? undefined : "equipment,event", limit: 100, cursor },
    }),
  );
}

export function GearOutPage() {
  const shop = useShop();
  const today = dayIn(shop.timezone, shop.now());
  const read = useRead(() => loadGearOut(shop.mode === "hosted"), [shop.mode]);

  if (read.status === "loading") return <Loading label={copy.gear.loading} />;
  if (read.status === "error") return <ErrorState error={read.error} onRetry={read.reload} />;
  if (read.data.length === 0) return <Empty label={copy.gear.empty} />;

  const rows = read.data.map((row) => ({ row, due: reservationDay(row.end_date, shop.timezone) }))
    .sort((a, b) => a.due === b.due ? 0 : !a.due ? 1 : !b.due ? -1 : a.due.localeCompare(b.due));

  return (
    <div>
      <h1 className="starter-title">{copy.topBar.gearOut}</h1>
      {shop.browserTimezone && <p className="mb-4 text-sm">{copy.gear.browserZone(shop.timezone)}</p>}
      <ul className="starter-surface">
        {rows.map(({ row, due }) => {
          const overdue = due !== null && due < today;
          return (
            <li key={row.id} className="starter-row">
              <div className="starter-lead">
                <span className="font-medium text-neutral-900">{row.equipment?.name ?? row.equipment_id}</span>
                <span className="ml-2 text-neutral-500">{copy.job.qty(row.quantity)}</span>
                {(row.event || row.event_id) && canView(shop, "job") && (
                  <p>
                    <Link to={`/jobs/${row.event?.id ?? row.event_id}`} className="starter-link">
                      {row.event?.name ?? copy.pull.job}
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
