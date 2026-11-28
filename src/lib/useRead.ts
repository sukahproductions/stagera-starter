// Loads data for a page and tracks loading, error and ready, with a reload.
// `deps` are the plain values the load depends on (ids, dates); the load runs
// again whenever one changes, or when reload() is called.
import { useCallback, useEffect, useState } from "react";
import { StageraError } from "./api";

export type ReadState<T> =
  | { status: "loading" }
  | { status: "error"; error: StageraError }
  | { status: "ready"; data: T };

export function useRead<T>(
  load: () => Promise<T>,
  deps: readonly (string | number | boolean | null | undefined)[],
): ReadState<T> & { reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([...deps, attempt]);
  const [result, setResult] = useState<{ key: string; state: ReadState<T> } | null>(null);

  useEffect(() => {
    let live = true;
    load().then(
      (data) => {
        if (live) setResult({ key, state: { status: "ready", data } });
      },
      (err: unknown) => {
        if (!live) return;
        const error = err instanceof StageraError ? err : new StageraError(0, "unknown", "unknown");
        setResult({ key, state: { status: "error", error } });
      },
    );
    return () => {
      live = false;
    };
    // The load is the one from the render that produced this key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const state: ReadState<T> = result && result.key === key ? result.state : { status: "loading" };
  return { ...state, reload };
}
