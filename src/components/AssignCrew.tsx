// Unmounting the picker on cancel also discards late responses from an old review.
import { useState } from "react";
import type { CrewMember, Slot } from "../api/shapes";
import { copy } from "../copy";
import { ConfirmAction, prepare, type Prepared } from "../lib/actions";
import { readAllPages, StageraError, stageraGetAs, type CursorPage } from "../lib/api";
import { useShop } from "../lib/shop";
import { useRead } from "../lib/useRead";
import { Empty, ErrorState, Loading, messageFor } from "./States";

type Props = { slot: Slot; onAssigned: () => void };

export function AssignCrew({ slot, onAssigned }: Props) {
  const shop = useShop();
  const [open, setOpen] = useState(false);
  if (shop.mode === "hosted" || !shop.enabledActions?.includes("crew.assign")) return null;
  if (!open) {
    return <button type="button" className="starter-link" onClick={() => setOpen(true)}>{copy.job.assign}</button>;
  }
  return <Picker key={slot.id} slot={slot} onAssigned={onAssigned} close={() => setOpen(false)} />;
}

async function loadCrew() {
  const rows = await readAllPages((cursor) =>
    stageraGetAs<CursorPage<CrewMember>>("/crew_members", { query: { limit: 100, cursor } }));
  return rows.filter((member) => member.id && member.is_active);
}

function Picker({ slot, onAssigned, close }: Props & { close: () => void }) {
  const crew = useRead(loadCrew, []);
  const [choice, setChoice] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function review() {
    if (!choice || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      setPrepared(await prepare("crew.assign", { slot_id: slot.id, crew_member_id: choice }));
    } catch (err) {
      setProblem(err instanceof StageraError ? messageFor(err) : copy.unknownError);
    } finally {
      setBusy(false);
    }
  }

  if (prepared) {
    return <ConfirmAction prepared={prepared} onDone={() => { close(); onAssigned(); }} onCancel={close} />;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {problem && <p role="alert" className="w-full text-red-700">{problem}</p>}
      {crew.status === "loading" && <Loading label={copy.job.loadingCrew} />}
      {crew.status === "error" && <ErrorState error={crew.error} onRetry={crew.reload} />}
      {crew.status === "ready" && (crew.data.length ? (
        <>
          <label htmlFor={`crew-${slot.id}`}>{copy.job.pickCrew}</label>
          <select className="starter-input" disabled={busy} id={`crew-${slot.id}`} value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">{copy.job.pickPlaceholder}</option>
            {crew.data.map((member) => (
              <option key={member.id} value={member.id}>
                {`${member.first_name} ${member.last_name}`.trim()}
              </option>
            ))}
          </select>
          <button type="button" className="starter-button" onClick={review} disabled={!choice || busy}>
            {busy ? copy.job.preparing : copy.job.review}
          </button>
        </>
      ) : <Empty label={copy.job.noMembers} />)}
      <button type="button" onClick={close} className="starter-link">{copy.job.cancel}</button>
    </div>
  );
}
