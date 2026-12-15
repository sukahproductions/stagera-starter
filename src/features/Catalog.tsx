import { useState } from "react";
import { Empty, ErrorState } from "../components/States";
import { prepare } from "../lib/actions";
import { useShop } from "../lib/shop";
import type { Availability, Draft, Equipment, Named } from "./draft";
import { money, validRate } from "./draft";
import { ReviewButton } from "./ReviewButton";
import type { StageraError } from "../lib/api";

export type Stock = {
  equipment: Equipment[];
  categories: Named[];
  counts: Map<string, Availability>;
  loading: boolean;
  error?: StageraError;
  retry: () => void;
  reloadCatalog: () => void;
};

function RateEditor({ item, onDone }: { item: Equipment; onDone: () => void }) {
  const [rate, setRate] = useState(String(item.daily_rate ?? ""));
  const [unknown, setUnknown] = useState(false);
  const sample = useShop().mode === "fake";
  if (unknown) return <p role="alert">Check this item's rate in Stagera before making another change.</p>;
  return <div className="q-rate-editor">
    <label>Daily rate for {item.name}
      <input type="number" min="0" step="0.01" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
    </label>
    <ReviewButton label="Review rate" disabled={!validRate(rate) || Number(rate) === item.daily_rate}
      request={async () => {
        const prepared = await prepare("equipment.update", { id: item.id, daily_rate: Number(rate) });
        if (prepared.target.id !== item.id || prepared.changes.daily_rate !== Number(rate)) {
          throw new Error("Stagera did not confirm the item and rate. No change was made.");
        }
        return prepared;
      }}
      onDone={onDone} onUncertain={() => setUnknown(true)}>
      <div className="q-pad">
        <h2>{item.name}</h2>
        <p>Change the {sample ? "sample " : ""}catalog rate from {money(item.daily_rate, sample)} to {money(Number(rate), sample)} per day.</p>
        <p>This draft keeps its existing rates.</p>
      </div>
    </ReviewButton>
  </div>;
}

type CatalogProps = {
  stock: Stock;
  draft?: Draft;
  add?: (item: Equipment) => void;
  compact?: boolean;
  prices: boolean;
};

export function Catalog({ stock, draft, add, compact, prices }: CatalogProps) {
  const shop = useShop();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [editing, setEditing] = useState("");
  const [notice, setNotice] = useState("");
  const { equipment, categories, counts } = stock;
  const editRate = !compact && shop.mode !== "hosted" && shop.enabledActions?.includes("equipment.update");
  const rows = equipment.filter((item) => (!category || category === item.category_id) &&
    [item.name, item.brand, item.model].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const classes = compact ? "q-pick" : "q-gear";
  return <section id="picker" className={compact ? "q-picker" : "q-panel"} aria-label="Inventory picker">
    {compact && <div className="q-head"><h2>Inventory</h2><a className="q-mobile" href="#editor">Back to quote ↑</a></div>}
    <div className="q-filters">
      <input type="search" aria-label="Search inventory" placeholder="Search gear" value={search} onChange={(e) => setSearch(e.target.value)} />
      {categories.length > 0 && <select aria-label="Inventory category" value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="">All categories</option>
        {categories.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select>}
    </div>
    {stock.error && <ErrorState error={stock.error} onRetry={stock.retry} />}
    {stock.loading && <p className="q-pad" role="status">Checking availability</p>}
    <div role="status" className={notice ? "q-info" : "sr-only"}>{notice}</div>
    {!compact && <div className="q-gear q-columns" aria-hidden="true">
      <span>Equipment</span><span>Stock</span><span>Reserved</span><span>Held</span><span>Available</span><span>{draft && "In draft"}</span>
    </div>}
    <div className="q-results">
      {rows.length === 0 && !stock.loading && <Empty label={equipment.length ? "No gear matches your filters." : "No gear is listed."} />}
      {rows.map((item) => {
        const count = counts.get(item.id);
        const quoted = draft?.lines.find((line) => line.equipmentId === item.id);
        const full = !!draft && !quoted && draft.lines.length >= 250;
        const addButton = add && <button type="button" aria-label={`Add ${item.name} to quote`} disabled={full}
          className="q-button" onClick={() => {
            add(item);
            setNotice(`${item.name} added. ${Number(quoted?.quantity || 0) + 1} in the draft.`);
          }}>{compact ? "+" : "Add to quote"}</button>;
        return <div key={item.id}>
          <div className={classes}>
            <div><strong>{item.name}</strong>
              <small>
                {prices && (item.daily_rate == null ? "No rate set" : money(item.daily_rate, shop.mode === "fake") + " / day")}
                {compact && <span className="q-ok">{prices ? " · " : ""}{count ? `${count.available_quantity} available` : "Availability unknown"}</span>}
                {editRate && <button className="q-link" onClick={() => setEditing(editing === item.id ? "" : item.id)}>
                  {editing === item.id ? "Cancel" : "Edit rate"}
                </button>}
              </small>
            </div>
            {!compact && <>
              <span><small>Stock</small>{count?.stock_quantity ?? "?"}</span>
              <span><small>Reserved</small>{count?.reserved_quantity ?? "?"}</span>
              <span><small>Held</small>{count?.held_quantity ?? "?"}</span>
              <strong><small>Available</small>{count?.available_quantity ?? "?"}</strong>
              <span><small>{draft && "In draft"}</small>{draft && (quoted?.quantity || "0")}</span>
            </>}
            {addButton}
          </div>
          {editRate && editing === item.id && <RateEditor item={item} onDone={() => {
            setEditing(""); setNotice("Catalog rate updated."); stock.reloadCatalog();
          }} />}
        </div>;
      })}
    </div>
  </section>;
}
