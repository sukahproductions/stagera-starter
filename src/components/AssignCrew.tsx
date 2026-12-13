// The pattern to copy for a new change. Crew assign: pick an active crew
// member for an open spot, prepare crew.assign, show Stagera's summary in
// <ConfirmAction>, and change nothing until the person clicks yes.
// The action must also be listed in stagera.actions.json.
import { useState } from "react";
import type { CrewMember, Slot } from "../api/shapes";
import { copy } from "../copy";
import { ConfirmAction, prepare, type Prepared } from "../lib/actions";
import { readAllPages, StageraError, stageraGetAs } from "../lib/api";
import { messageFor } from "./States";
import { useShop } from "../lib/shop";

type Page<T> = { data: T[]; pagination?: { next_cursor?: string | null; has_more?: boolean } };

export function AssignCrew({ slot, onAssigned }: { slot: Slot; onAssigned: () => void }) {
  const [open, setOpen] = useState(false);
  const [crew, setCrew] = useState<CrewMember[] | null>(null);
  const [choice, setChoice] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const shop = useShop();

  const start = () => {
    setOpen(true);
    setProblem(null);
    readAllPages((cursor) => stageraGetAs<Page<CrewMember>>("/crew_members", { query: { limit: 100, cursor } })).then(
      (rows) => setCrew(rows.filter((member) => member.is_active)),
      (err: unknown) => setProblem(err instanceof StageraError ? messageFor(err) : copy.unknownError),
    );
  };

  const review = () => {
    if (!choice) return;
    setBusy(true);
    setProblem(null);
    prepare("crew.assign", { slot_id: slot.id, crew_member_id: choice }).then(
      (result) => {
        setBusy(false);
        setPrepared(result);
      },
      (err: unknown) => {
        setBusy(false);
        setProblem(err instanceof StageraError ? messageFor(err) : copy.unknownError);
      },
    );
  };

  const close = () => {
    setOpen(false);
    setPrepared(null);
    setChoice("");
  };

  if (shop.mode === "hosted") return null;

  if (!open) {
    return (
      <button type="button" onClick={start} className="text-sm font-medium text-[var(--accent)] hover:underline">
        {copy.job.assign}
      </button>
    );
  }

  return (
    <div className="mt-2 space-y-2">
      {problem && (
        <p role="alert" className="text-sm text-red-700">
          {problem}
        </p>
      )}
      {prepared ? (
        <ConfirmAction
          prepared={prepared}
          onDone={() => {
            close();
            onAssigned();
          }}
          onCancel={close}
        />
      ) : crew === null ? (
        !problem && <p className="text-sm text-neutral-500">{copy.job.loadingCrew}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`crew-${slot.id}`} className="text-sm text-neutral-700">
            {copy.job.pickCrew}
          </label>
          <select
            id={`crew-${slot.id}`}
            value={choice}
            onChange={(event) => setChoice(event.target.value)}
            className="border border-neutral-300 bg-white px-2 py-1 text-sm"
          >
            <option value="">{copy.job.pickPlaceholder}</option>
            {crew.map((member) => (
              <option key={member.id} value={member.id}>
                {`${member.first_name} ${member.last_name}`.trim()}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={review}
            disabled={!choice || busy}
            className="bg-[var(--accent)] px-3 py-1 text-sm font-medium text-white disabled:opacity-50"
          >
            {busy ? copy.job.preparing : copy.job.review}
          </button>
          <button type="button" onClick={close} className="px-2 py-1 text-sm text-neutral-700 hover:bg-neutral-100">
            {copy.job.cancel}
          </button>
        </div>
      )}
    </div>
  );
}
