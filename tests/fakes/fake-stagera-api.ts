// A fake Stagera Public API v2 for server tests. It checks the bearer token
// against the fake authorization server, records every request it receives,
// and implements the demo actions with the real prepare and execute
// contract: a 43 character confirmation token, a five minute window, and
// X-Stagera-Confirmation plus Idempotency-Key on execute.
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { fakeShopRead } from "./fake-shop";
import { createShop } from "./shop-data";
import { prepareFakeAction, type FakeChange } from "./shop-actions";

export const FAKE_API_BASE_PATH = "/functions/v1/api/v2";

export type RecordedRequest = {
  method: string;
  path: string;
  search: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
};

type Confirmation = { action: string; body: string; expiresAt: number; claimed: boolean; apply: FakeChange["apply"] };

export type FakeApiOptions = {
  /** Execute closes the connection without answering (outcome unknown). */
  executeDrop?: boolean;
  /** GET /huge answers with this many bytes. */
  hugeBytes?: number;
  /** Delay the response */
  delayMs?: number;
  /** Serve the made-up shop from fake-shop.ts for reads. */
  shop?: boolean;
  /** Every call answers 401 mcp_access_revoked, as after a revoke in Stagera. */
  revoked?: boolean;
};

export type FakeStageraApi = {
  url: string;
  base: string;
  requests: RecordedRequest[];
  confirmations: Map<string, Confirmation>;
  executed: { action: string; body: string; idempotencyKey: string; token: string }[];
  close: () => Promise<void>;
};

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString("utf8");
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json", "X-Request-Id": "fake-request" });
  res.end(JSON.stringify(body));
}

export async function startFakeStageraApi(
  isValidAccessToken: (token: string) => boolean,
  options: FakeApiOptions = {},
): Promise<FakeStageraApi> {
  const shop = options.shop ? createShop() : null;
  const requests: RecordedRequest[] = [];
  const confirmations = new Map<string, Confirmation>();
  const executed: FakeStageraApi["executed"] = [];

  const httpServer: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://fake-api");
      const body = await readBody(req);
      if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
      requests.push({
        method: req.method ?? "",
        path: url.pathname,
        search: url.search,
        headers: { ...req.headers },
        body,
      });
      const auth = req.headers.authorization ?? "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (!isValidAccessToken(token)) {
        json(res, 401, { error: { code: "invalid_credentials", message: "Invalid MCP OAuth token" } });
        return;
      }
      if (!url.pathname.startsWith(`${FAKE_API_BASE_PATH}/`)) {
        json(res, 404, { error: { code: "not_found" } });
        return;
      }
      const path = url.pathname.slice(FAKE_API_BASE_PATH.length);
      if (options.revoked) {
        json(res, 401, { error: { code: "mcp_access_revoked", message: "This MCP connection has been revoked" } });
        return;
      }
      if (req.method === "GET" && path === "/huge" && options.hugeBytes) {
        json(res, 200, { data: "x".repeat(options.hugeBytes) });
        return;
      }
      if (req.method === "GET" && shop) {
        const reply = fakeShopRead(shop, path, url.searchParams);
        if (reply !== null) {
          json(res, 200, reply);
          return;
        }
      }
      if (req.method === "GET" && path === "/account_settings") {
        json(res, 200, { data: { company_name: "Fake Sound Co", timezone: "America/Chicago" } });
        return;
      }
      if (req.method === "GET" && path === "/events") {
        json(res, 200, { data: [], pagination: { next_cursor: null, has_more: false } });
        return;
      }
      const route = /^\/actions\/([a-z_]+)\/([a-z_]+)\/(prepare|execute)$/.exec(path);
      const action = route ? route[1] + "." + route[2] : "";
      if (req.method === "POST" && route?.[3] === "prepare") {
        const parsed = JSON.parse(body || "{}") as Record<string, unknown>;
        const proposal = prepareFakeAction(shop, action, parsed);
        if (!proposal) {
          json(res, 422, { error: { code: "invalid_action_input", message: "Check the selected records and required fields." } });
          return;
        }
        const confirmationToken = randomBytes(32).toString("base64url");
        const expiresAt = Date.now() + 300_000;
        for (const [key, entry] of confirmations) if (entry.expiresAt <= Date.now()) confirmations.delete(key);
        confirmations.set(confirmationToken, { action, body, expiresAt, claimed: false, apply: proposal.apply });
        json(res, 201, {
          data: {
            action, capability: proposal.capability,
            confirmation_token: confirmationToken,
            expires_at: new Date(expiresAt).toISOString(),
            target: proposal.preview.target,
            preview: proposal.preview,
          },
        });
        return;
      }
      if (req.method === "POST" && route?.[3] === "execute") {
        if (options.executeDrop) {
          req.socket.destroy();
          return;
        }
        const confirmationToken = String(req.headers["x-stagera-confirmation"] ?? "");
        const idempotencyKey = String(req.headers["idempotency-key"] ?? "");
        const confirmation = confirmations.get(confirmationToken);
        if (!confirmation || confirmation.claimed || !idempotencyKey || confirmation.action !== action || confirmation.expiresAt <= Date.now()) {
          json(res, 409, { error: { code: "confirmation_invalid" } });
          return;
        }
        if (confirmation.body !== body) {
          json(res, 409, { error: { code: "confirmation_invalid" } });
          return;
        }
        confirmation.claimed = true;
        const result = confirmation.apply();
        if (!result) {
          json(res, 409, { error: { code: "stale_target", message: "This record changed. Please review it again." } });
          return;
        }
        executed.push({ action, body, idempotencyKey, token: confirmationToken });
        json(res, result.status, { data: result.data });
        return;
      }
      json(res, 404, { error: { code: "not_found", message: "Not found" } });
    })().catch(() => json(res, 500, { error: { code: "fake_failure" } }));
  });

  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const port = (httpServer.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}`;
  return {
    url,
    base: `${url}${FAKE_API_BASE_PATH}`,
    requests,
    confirmations,
    executed,
    close: () =>
      new Promise<void>((resolve) => {
        httpServer.closeAllConnections();
        httpServer.close(() => resolve());
      }),
  };
}
