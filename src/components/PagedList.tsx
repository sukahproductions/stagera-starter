import { useState, type ReactNode } from "react";
import { copy } from "../copy";
import { nextCursor, type CursorPage } from "../lib/api";
import { useRead } from "../lib/useRead";
import { Empty, ErrorState, Loading } from "./States";

type Props<T> = {
  load: (cursor?: string) => Promise<CursorPage<T>>;
  loading: string;
  empty: string;
  children: (rows: T[]) => ReactNode;
};

/** One request per page. Give this component a new key when a filter changes. */
export function PagedList<T>({ load, loading, empty, children }: Props<T>) {
  const [history, setHistory] = useState<string[]>([]);
  const cursor = history.at(-1);
  const read = useRead(async () => {
    const page = await load(cursor);
    return { rows: page.data, next: nextCursor(page, new Set(history)) };
  }, [cursor]);

  const next = read.status === "ready" ? read.data.next : null;
  return (
    <>
      {read.status === "loading" && <Loading label={loading} />}
      {read.status === "error" && <ErrorState error={read.error} onRetry={read.reload} />}
      {read.status === "ready" && (read.data.rows.length > 0
        ? children(read.data.rows)
        : <Empty label={cursor || next ? copy.list.emptyPage : empty} />)}
      {(cursor || next) && (
        <nav aria-label={copy.list.pages} className="starter-list-nav">
          <button type="button" disabled={!cursor} onClick={() => setHistory(history.slice(0, -1))}>
            {copy.list.previous}
          </button>
          <span aria-live="polite">{copy.list.page(history.length + 1)}</span>
          <button type="button" disabled={!next} onClick={() => next && setHistory([...history, next])}>
            {copy.list.next}
          </button>
        </nav>
      )}
    </>
  );
}
