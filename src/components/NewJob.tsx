import { useState, type FormEvent } from "react";
import { copy } from "../copy";
import { ConfirmAction, prepare, type Prepared } from "../lib/actions";
import { readAllPages, StageraError, stageraGet } from "../lib/api";
import { dayIn } from "../lib/dates";
import { useShop } from "../lib/shop";
import { useRead } from "../lib/useRead";
import { messageFor } from "./States";

const words = copy.jobs;

function ClientSelect() {
  const clients = useRead(() => readAllPages((cursor) =>
    stageraGet("/clients", { query: { limit: 100, cursor, archived: false } })), []);
  if (clients.status === "error") {
    return (
      <div role="alert">
        {words.missingClient} <button type="button" className="starter-link" onClick={clients.reload}>{copy.states.retry}</button>
      </div>
    );
  }
  return (
    <label>
      {words.client}
      <select className="starter-input" name="client_id" disabled={clients.status === "loading"}>
        <option value="">{clients.status === "loading" ? copy.clients.loading : words.noClient}</option>
        {clients.status === "ready" && clients.data.map((client) => client.id && (
          <option key={client.id} value={client.id}>{client.name || copy.clients.untitled}</option>
        ))}
      </select>
    </label>
  );
}

type Props = { close: () => void; created: (id?: string) => void };

export function NewJob({ close, created }: Props) {
  const shop = useShop();
  const [start, setStart] = useState(() => dayIn(shop.timezone, shop.now()));
  const [end, setEnd] = useState(start);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [preview, setPreview] = useState<Prepared | null>(null);

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || preview) return;
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name") ?? "").trim();
    const venue = String(fields.get("venue") ?? "").trim();
    const client = String(fields.get("client_id") ?? "");
    if (!name || !venue || !start || !end || start > end) {
      setProblem(words.invalid);
      return;
    }
    setProblem("");
    setBusy(true);
    try {
      setPreview(await prepare("event.create", {
        name, venue, start_date: start, end_date: end, ...(client ? { client_id: client } : {}),
      }));
    } catch (err) {
      setProblem(err instanceof StageraError ? messageFor(err) : copy.unknownError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="starter-surface mb-5 p-5">
      <form hidden={!!preview} onSubmit={review} aria-label={words.create}>
        <fieldset className="starter-job-fields" disabled={busy}>
          <label>{words.name}<input className="starter-input" name="name" required /></label>
          <label>{words.venue}<input className="starter-input" name="venue" required /></label>
          <ClientSelect />
          <label>{words.start}
            <input className="starter-input" type="date" value={start} required onChange={(e) => {
              setStart(e.target.value);
              if (end < e.target.value) setEnd(e.target.value);
            }} />
          </label>
          <label>{words.end}
            <input className="starter-input" type="date" value={end} min={start} required onChange={(e) => setEnd(e.target.value)} />
          </label>
        </fieldset>
        {problem && <p role="alert" className="mt-3 text-red-700">{problem}</p>}
        <div className="mt-4 flex items-center gap-4">
          <button type="submit" className="starter-button" disabled={busy}>{busy ? copy.job.preparing : words.preview}</button>
          <button type="button" onClick={close} className="starter-link">{copy.job.cancel}</button>
        </div>
      </form>
      {preview && (
        <ConfirmAction
          prepared={preview}
          onCancel={() => setPreview(null)}
          onDone={({ body }) => {
            const id = (body as { data?: { id?: unknown } } | null)?.data?.id;
            created(typeof id === "string" ? id : undefined);
          }}
        />
      )}
    </div>
  );
}
