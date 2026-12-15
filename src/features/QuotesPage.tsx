import { useState } from "react";
import { Empty, ErrorState, Loading } from "../components/States";
import { Link, navigate } from "../lib/router";
import { useRead } from "../lib/useRead";
import { useShop } from "../lib/shop";
import { list, money, type Quote } from "./draft";
import { Workspace } from "./InventoryPage";
import { QuoteDetail } from "./QuoteDetail";

function ExistingQuotes() {
  const sample = useShop().mode === "fake";
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const read = useRead(() => list<Quote>("/quotes"), []);
  if (read.status === "loading") return <Loading label="Loading quotes" />;
  if (read.status === "error") return <ErrorState error={read.error} onRetry={read.reload} />;
  const rows = read.data.filter((row) => [row.quote_number, row.title, row.status].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  if (selected) return <>
    <button className="q-button q-back" onClick={() => setSelected("")}>← All quotes</button>
    <QuoteDetail id={selected} />
  </>;
  return <section className="q-panel" aria-label="Saved quotes">
    <div className="q-head"><h2>Saved quotes</h2><input type="search" aria-label="Search quotes" placeholder="Search quotes"
      value={query} onChange={(e) => setQuery(e.target.value)} /></div>
    {rows.length === 0 && <Empty label={read.data.length ? "No matching quotes." : "No saved quotes yet."} />}
    {rows.map((row) => <div className="q-record" key={row.id}>
      <button onClick={() => setSelected(row.id)}>{row.quote_number} · {row.title}</button>
      <span>{row.status}</span><strong>{money(row.total_amount, sample)}</strong>
    </div>)}
  </section>;
}

export function QuotesPage() {
  const shop = useShop();
  const [showList, setShowList] = useState(false);
  const hosted = shop.mode === "hosted";
  const query = new URLSearchParams(window.location.search);
  const quoteId = query.get("quote_id");
  const saved = showList || query.get("view") === "saved";
  if (hosted && (!shop.me?.sees_prices || !shop.me.scopes.includes("quotes:read"))) {
    return <Empty label="Your role cannot see quotes and prices." />;
  }
  if (quoteId) return <div className="q-app">
    <div className="q-title">
      <h1>Quotes</h1>
      <Link className="q-button" to="/quotes?view=saved">← All quotes</Link>
    </div>
    <QuoteDetail id={quoteId} />
  </div>;
  return <div className="q-app">
    <div className="q-title">
      <h1>Quotes</h1>
      {hosted ? <span>Read only</span> :
        <button className="q-button" onClick={() => {
          setShowList(!saved);
          if (query.has("view")) navigate("/quotes");
        }}>{saved ? "Draft builder" : "Saved quotes"}</button>}
    </div>
    {hosted || saved ? <ExistingQuotes /> : <Workspace editor />}
  </div>;
}
