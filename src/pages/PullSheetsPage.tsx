import { PagedList } from "../components/PagedList";
import { Empty, ErrorState, Loading } from "../components/States";
import { copy } from "../copy";
import { canView } from "../lib/access";
import { stageraGet } from "../lib/api";
import { Link } from "../lib/router";
import { useShop } from "../lib/shop";
import { useRead } from "../lib/useRead";

const words = copy.pull;

export function PullSheetsPage({ eventId }: { eventId?: string }) {
  return (
    <>
      <h1 className="starter-title">{words.title}</h1>
      {eventId && <p className="mb-4">{words.filtered} <Link className="starter-link" to="/pull-sheets">{words.back}</Link></p>}
      <div className="starter-surface">
        <PagedList
          key={eventId || "all"}
          load={(cursor) => stageraGet("/pick_lists", { query: { event_id: eventId, limit: 25, cursor } })}
          loading={words.loading}
          empty={words.empty}
        >
          {(sheets) => (
            <ul>
              {sheets.map((sheet, i) => (
                <li className="starter-row" key={sheet.id ?? i}>
                  <div className="starter-lead">
                    <h2>{sheet.id
                      ? <Link to={`/pull-sheets/${encodeURIComponent(sheet.id)}`}>{sheet.name || words.untitled}</Link>
                      : sheet.name || words.untitled}
                    </h2>
                  </div>
                  <span>{sheet.status?.replaceAll("_", " ")}</span>
                </li>
              ))}
            </ul>
          )}
        </PagedList>
      </div>
    </>
  );
}

export function PullSheetPage({ id }: { id: string }) {
  const shop = useShop();
  const expand = shop.mode === "hosted" ? undefined : "equipment";
  const read = useRead(() => stageraGet("/pick_lists/{id}", { params: { id }, query: { expand } }), [id, expand]);
  if (read.status === "loading") return <Loading label={words.loading} />;
  if (read.status === "error") return <ErrorState error={read.error} onRetry={read.reload} />;
  const sheet = read.data.data;
  return (
    <>
      <div className="starter-heading">
        <h1 className="starter-title">{sheet.name || words.untitled}</h1>
        {sheet.event_id && canView(shop, "job") && (
          <Link className="starter-button" to={`/jobs/${encodeURIComponent(sheet.event_id)}`}>{words.job}</Link>
        )}
      </div>
      <div className="starter-surface overflow-x-auto">
        {!sheet.items?.length ? <Empty label={words.emptyItems} /> : (
          <table className="starter-manifest">
            <thead><tr>
              {[words.item, words.stage, words.needed, words.picked, words.loaded, words.returned, words.outstanding].map((label) =>
                <th scope="col" key={label}>{label}</th>)}
            </tr></thead>
            <tbody>
              {sheet.items.map((item, i) => (
                <tr key={item.id ?? i}>
                  <th scope="row">{item.equipment?.name || item.custom_description || item.equipment_id || words.unknownItem}</th>
                  <td>{item.stage?.replaceAll("_", " ") || "-"}</td>
                  <td>{item.quantity ?? "-"}</td>
                  <td>{item.picked_quantity ?? "-"}</td>
                  <td>{item.loaded_quantity ?? "-"}</td>
                  <td>{item.returned_quantity ?? "-"}</td>
                  <td>{item.outstanding_quantity ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
