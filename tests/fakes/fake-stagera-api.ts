// A fake Stagera Public API v2 for server tests. It checks the bearer token
// against the fake authorization server, records every request it receives,
// and implements one action (crew.assign) with the real prepare and execute
// contract: a 43 character confirmation token, a five minute window, and
// X-Stagera-Confirmation plus Idempotency-Key on execute.
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { fakeShopRead } from "./fake-shop";

export const FAKE_API_BASE_PATH = "/functions/v1/api/v2";

export type RecordedRequest = {
  method: string;
  path: string;
  search: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
};

type Confirmation = { action: string; body: string; expiresAt: number; claimed: boolean };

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
      if (req.method === "GET" && options.shop) {
        const reply = fakeShopRead(path, url.searchParams, new Date());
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
      if (req.method === "POST" && path === "/actions/crew/assign/prepare") {
        const parsed = JSON.parse(body || "{}") as Record<string, unknown>;
        if (typeof parsed.slot_id !== "string" || typeof parsed.crew_member_id !== "string") {
          json(res, 422, { error: { code: "missing_action_field" } });
          return;
        }
        const confirmationToken = randomBytes(32).toString("base64url");
        const expiresAt = Date.now() + 300_000;
        confirmations.set(confirmationToken, { action: "crew.assign", body, expiresAt, claimed: false });
        json(res, 201, {
          data: {
            action: "crew.assign",
            capability: "crew:write",
            confirmation_token: confirmationToken,
            expires_at: new Date(expiresAt).toISOString(),
            target: { type: "shift_role_slot", id: parsed.slot_id, version: "v1" },
            preview: {
              summary: "Assign Pat to A1 on Fake Gala",
              target: { id: parsed.slot_id },
              changes: { crew_member_id: parsed.crew_member_id },
              warnings: [],
            },
          },
        });
        return;
      }
      if (req.method === "POST" && path === "/actions/crew/assign/execute") {
        if (options.executeDrop) {
          req.socket.destroy();
          return;
        }
        const confirmationToken = String(req.headers["x-stagera-confirmation"] ?? "");
        const idempotencyKey = String(req.headers["idempotency-key"] ?? "");
        const confirmation = confirmations.get(confirmationToken);
        if (!confirmation || confirmation.claimed || !idempotencyKey) {
          json(res, 409, { error: { code: "confirmation_invalid" } });
          return;
        }
        if (confirmation.body !== body) {
          json(res, 409, { error: { code: "confirmation_invalid" } });
          return;
        }
        confirmation.claimed = true;
        executed.push({ action: "crew.assign", body, idempotencyKey, token: confirmationToken });
        json(res, 200, { data: { status: "assigned" } });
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
