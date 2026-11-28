// An in-process fake of the local server as the browser sees it
// (/api/session, /api/stagera/*, /api/actions/*). It replaces global fetch in
// jsdom tests and records every call.
import { vi } from "vitest";

export type FakeReply = { status?: number; body: unknown };
export type FakeHandler = FakeReply | "pending" | ((url: URL, init: RequestInit) => FakeReply | "pending");

export type FakeCall = { method: string; url: URL; headers: Headers; body: string | null };

export type FakeBrowserApi = {
  calls: FakeCall[];
  set: (key: string, handler: FakeHandler) => void;
  callsTo: (method: string, path: string) => FakeCall[];
  restore: () => void;
};

// Keys are "METHOD /path" with no query string.
export function installFakeApi(routes: Record<string, FakeHandler>): FakeBrowserApi {
  const table = new Map<string, FakeHandler>(Object.entries(routes));
  const calls: FakeCall[] = [];
  const original = globalThis.fetch;
  const fake = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:8719");
    const method = (init.method ?? "GET").toUpperCase();
    calls.push({
      method,
      url,
      headers: new Headers(init.headers),
      body: typeof init.body === "string" ? init.body : null,
    });
    const handler = table.get(`${method} ${url.pathname}`);
    const reply = typeof handler === "function" ? handler(url, init) : handler;
    if (reply === "pending") return new Promise<Response>(() => undefined);
    if (!reply) {
      return new Response(JSON.stringify({ error: { code: "not_found", message: "Not found" } }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  globalThis.fetch = fake as typeof fetch;
  return {
    calls,
    set: (key, handler) => table.set(key, handler),
    callsTo: (method, path) => calls.filter((c) => c.method === method && c.url.pathname === path),
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

export const SERVER_ERROR: FakeReply = {
  status: 500,
  body: { error: { code: "internal_error", message: "Failed to load" } },
};
