import type { ShopInfo } from "../lib/shop";
import { stageraGet, StageraError } from "../lib/api";
import { useShop } from "../lib/shop";
import { useRead } from "../lib/useRead";

const names = new Map([
  ["front-desk", "Front Desk"], ["quote-builder", "Quote Builder"],
  ["quote-chaser", "Quote Chaser"], ["advance-desk", "Advance Desk"], ["crew-booker", "Crew Booker"],
]);
const modes = new Map([["off", "Off"], ["study", "Studying history"], ["shadow", "Preview only"], ["live", "Live"]]);
const sample = { data: [...names.keys()].map((key, i) => ({
  key, enabled: i === 0 || i === 2 ? null : i !== 4,
  mode: [null, "shadow", null, "study", "off"][i], open_decisions: [2, 0, 0, 0, 0][i],
})) };

export function parseAgents(body: unknown) {
  if (!body || typeof body !== "object" || !("data" in body) || !Array.isArray(body.data)) {
    throw new StageraError(502, "invalid_agents", "Invalid agent list");
  }
  const rows = new Map<string, { label: string; count: number }>();
  for (const row of body.data) {
    if (!row || typeof row.key !== "string") throw new StageraError(502, "invalid_agent", "Invalid agent");
    if (!names.has(row.key)) continue;
    const managed = row.enabled === null && row.mode === null;
    if (rows.has(row.key) || !Number.isSafeInteger(row.open_decisions) || row.open_decisions < 0 ||
        (!managed && (typeof row.enabled !== "boolean" || !modes.has(row.mode) || row.enabled !== (row.mode !== "off")))) {
      throw new StageraError(502, "invalid_status", "Invalid agent status");
    }
    rows.set(row.key, { label: managed ? "Check settings in Stagera" : modes.get(row.mode)!, count: row.open_decisions });
  }
  return rows;
}

export function agentStatusVisible(shop: ShopInfo) {
  return shop.mode === "fake" || shop.mode === "live";
}

export function AgentStatus() {
  const shop = useShop();
  if (!agentStatusVisible(shop)) return <p role="alert">Agent access is unavailable.</p>;
  return <StatusList key={JSON.stringify([shop.mode, shop.me?.organization_id, shop.me?.user_id])} />;
}

function StatusList() {
  const shop = useShop();
  const demo = shop.mode === "fake";
  const read = useRead(async () => parseAgents(demo ? sample : await stageraGet("/agents")), [shop.mode, shop.name]);
  return <section aria-label="Agent status" style={{ maxWidth: 820, margin: "auto", padding: 16 }}>
    <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <h1>Agent status</h1><button disabled={read.status === "loading"} onClick={read.reload}>Refresh</button>
    </header>
    <p>{demo ? "Sample data only" : shop.name} · Read only</p>
    {read.status === "loading" ? <p role="status">Loading agents…</p>
      : read.status === "error" ? <p role="alert">{read.error.status === 403
        ? "Agent access is unavailable for this connection. Check the grant, account role and Agents access."
        : "Agent status could not be verified. Refresh to try again."}</p>
      : read.data.size === 0 ? <p>No marketplace agents were returned.</p>
      : <ul className="starter-surface" style={{ listStyle: "none", padding: 0 }}>
        {[...names].map(([key, name]) => {
          const row = read.data.get(key);
          return <li className="starter-row" key={key} style={{ display: "flex", gap: 12, flexWrap: "wrap", padding: 16, alignItems: "center" }}>
            <strong style={{ flex: "1 0 140px" }}>{name}</strong>
            <span>{row?.label ?? "Not returned"}</span>
            {row && <span>{row.count} open {row.count === 1 ? "decision" : "decisions"}</span>}
          </li>;
        })}
      </ul>}
    {!demo && read.status === "ready" && read.data.size > 0 &&
      <p><a href="https://app.stagera.ai/agents/decisions" target="_blank" rel="noreferrer">Review decisions in Stagera</a> · Verify the workspace before approving.</p>}
  </section>;
}
