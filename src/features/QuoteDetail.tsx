import { Empty, ErrorState, Loading } from "../components/States";
import { stageraGetAs } from "../lib/api";
import { useRead } from "../lib/useRead";
import { useShop } from "../lib/shop";
import { money, type Quote } from "./draft";

type SavedLine = {
  description: string;
  quantity: number;
  unit_price: number;
  factor?: number | null;
  rate_type?: string | null;
  adjusted_total?: number | null;
};
type SavedQuote = Quote & { notes?: string | null; line_items?: SavedLine[] };

export function QuoteDetail({ id }: { id: string }) {
  const sample = useShop().mode === "fake";
  const read = useRead(() => stageraGetAs<{ data: SavedQuote }>("/quotes/{id}", { params: { id } }), [id]);
  if (read.status === "loading") return <Loading label="Loading quote" />;
  if (read.status === "error") return <ErrorState error={read.error} onRetry={read.reload} />;
  const quote = read.data.data;
  if (!quote) return <Empty label="Quote unavailable." />;
  return <section className="q-panel">
    <div className="q-head"><h2>{quote.quote_number} · {quote.title}</h2><span>{quote.status} · Read only</span></div>
    {quote.line_items?.length ? quote.line_items.map((line, i) =>
      <div className="q-record" key={i}>
        <strong>{line.description}</strong>
        <span>{line.quantity} × {money(line.unit_price, sample)} {line.rate_type?.replaceAll("_", " ")}
          {line.factor != null && line.rate_type !== "flat" && ` × ${line.factor}`}</span>
        {line.adjusted_total != null && <strong>{money(line.adjusted_total, sample)}</strong>}
      </div>) : <Empty label="No line details returned." />}
    {quote.notes && <p className="q-pad q-notes">{quote.notes}</p>}
    <div className="q-pad q-totals">
      <div>Subtotal <span>{money(quote.subtotal, sample)}</span></div>
      <div>Tax <span>{money(quote.tax_amount, sample)}</span></div>
      <div className="q-total">Total <span>{money(quote.total_amount, sample)}</span></div>
    </div>
  </section>;
}
