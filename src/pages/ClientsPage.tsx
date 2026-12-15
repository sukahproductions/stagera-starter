import { useState } from "react";
import type { components } from "../api/schema";
import { PagedList } from "../components/PagedList";
import { Empty, ErrorState, Loading } from "../components/States";
import { copy } from "../copy";
import { stageraGet } from "../lib/api";
import { useRead } from "../lib/useRead";

const words = copy.clients;
type Client = components["schemas"]["Client"];

function Contacts({ id }: { id: string }) {
  const read = useRead(() => stageraGet("/client_contacts", { query: { client_id: id } }), [id]);
  if (read.status === "loading") return <Loading label={words.loadingContacts} />;
  if (read.status === "error") return <ErrorState error={read.error} onRetry={read.reload} />;
  const contacts = read.data.data;
  if (!contacts?.length) return <Empty label={words.noContacts} />;
  return (
    <ul className="w-full divide-y divide-[var(--rule)]">
      {contacts.map((contact, i) => (
        <li className="py-3" key={contact.id ?? i}>
          <strong>{[contact.name, contact.title, contact.is_primary && words.primary].filter(Boolean).join(" · ")}</strong>
          <p>{[contact.email, contact.phone].filter(Boolean).join(" · ")}</p>
        </li>
      ))}
    </ul>
  );
}

function ClientRow({ client }: { client: Client }) {
  const [show, setShow] = useState(false);
  return (
    <li className="starter-row">
      <div className="starter-lead">
        <h2>{client.name || words.untitled}</h2>
        <p>{[client.email, client.phone].filter(Boolean).join(" · ")}</p>
      </div>
      {client.id && (
        <button type="button" aria-expanded={show} className="starter-button" onClick={() => setShow(!show)}>
          {show ? words.hide : words.contacts}
        </button>
      )}
      {show && client.id && <Contacts id={client.id} />}
    </li>
  );
}

export function ClientsPage() {
  const [search, setSearch] = useState("");
  return (
    <>
      <div className="starter-heading">
        <h1 className="starter-title">{words.title}</h1>
        <form className="flex max-w-full gap-2" role="search" onSubmit={(event) => {
          event.preventDefault();
          setSearch(String(new FormData(event.currentTarget).get("search") ?? "").trim());
        }}>
          <input className="starter-input" type="search" name="search" aria-label={words.search} placeholder={words.search} />
          <button className="starter-button" type="submit">{words.submit}</button>
        </form>
      </div>
      <div className="starter-surface">
        <PagedList
          key={search}
          load={(cursor) => stageraGet("/clients", { query: { limit: 25, cursor, search: search || undefined, archived: false } })}
          loading={words.loading}
          empty={words.empty}
        >
          {(clients) => <ul>{clients.map((client, i) => <ClientRow key={client.id ?? i} client={client} />)}</ul>}
        </PagedList>
      </div>
    </>
  );
}
