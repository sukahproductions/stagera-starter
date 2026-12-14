import { useEffect, useRef, useState, type ReactNode } from "react";
import { messageFor, Loading } from "../components/States";
import { ConfirmAction, type ActionResult, type Prepared } from "../lib/actions";
import { StageraError } from "../lib/api";

// Prepare on the explicit click, never in an effect. The modal blocks edits to
// the underlying form until cancelled or resolved, including during execution.
export function ReviewButton({ label, disabled, request, children, onDone, onUncertain }: {
  label: string;
  disabled?: boolean;
  request: () => Promise<Prepared>;
  children: ReactNode;
  onDone: (result: ActionResult) => void;
  onUncertain: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const generation = useRef(0);
  const [open, setOpen] = useState(false);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => () => { generation.current++; }, []);

  function close() {
    generation.current++;
    dialog.current?.close();
    setOpen(false);
    setPrepared(null);
    setProblem("");
  }

  async function review() {
    const attempt = ++generation.current;
    setOpen(true);
    dialog.current?.showModal();
    try {
      const result = await request();
      if (attempt === generation.current) setPrepared(result);
    } catch (error) {
      if (attempt !== generation.current) return;
      setProblem(error instanceof StageraError ? messageFor(error)
        : error instanceof Error ? error.message : "Could not prepare this change.");
    }
  }

  return <>
    <button className="q-button q-primary" disabled={disabled} onClick={review}>{label}</button>
    <dialog ref={dialog} aria-label={label} onCancel={(e) => { e.preventDefault(); if (!busy) close(); }}>
      {open && children}
      {open && (prepared ? <ConfirmAction prepared={prepared} onBusy={setBusy} onCancel={close} onUncertain={onUncertain}
        onDone={(result) => { close(); onDone(result); }} /> :
        <div className="q-pad">
          {problem ? <p role="alert">{problem}</p> : <Loading label="Preparing the preview" />}
          <button className="q-button" onClick={close}>Cancel</button>
        </div>)}
    </dialog>
  </>;
}
