// Keep working copies across pages for this signed-in session only.
import { createContext, useContext, useState, type ReactNode } from "react";
import { navigate } from "../lib/router";
import { useShop } from "../lib/shop";
import { initialDraft, type Draft, type Equipment, type EventRow } from "./draft";

type DraftStore = {
  eventId: string;
  select: (id: string) => void;
  drafts: Map<string, Draft>;
  update: (id: string, draft: Draft, completing?: string) => void;
};
const DraftContext = createContext<DraftStore | null>(null);

export function DraftProvider({ children }: { children: ReactNode }) {
  const supplied = new URLSearchParams(window.location.search).get("event_id");
  const [eventId, setEventId] = useState(supplied || "");
  const [drafts, setDrafts] = useState(new Map<string, Draft>());
  if (supplied && supplied !== eventId) setEventId(supplied);
  const select = (id: string) => {
    navigate(window.location.pathname + "?event_id=" + encodeURIComponent(id));
    setEventId(id);
  };
  // History navigation can unmount a review while its request is in flight.
  // Only that request can replace a pending draft. Ignore stale completions.
  const update: DraftStore["update"] = (id, draft, completing) => setDrafts((prev) => {
    if (prev.get(id)?.saving !== completing) return prev;
    return new Map(prev).set(id, draft);
  });
  return <DraftContext.Provider value={{ eventId: supplied || eventId, select, drafts, update }}>{children}</DraftContext.Provider>;
}

export function useDraft() {
  const store = useContext(DraftContext);
  if (!store) throw new Error("Wrap the workspace in DraftProvider.");
  return store;
}

export function useJobDraft(job: EventRow, items: Equipment[]) {
  const { drafts, update } = useDraft();
  const { mode } = useShop();
  const draft = drafts.get(job.id) ?? initialDraft(job, items, mode === "fake");
  const setDraft = (next: Draft, completing?: string) => update(job.id, next, completing);
  return { draft, setDraft };
}
