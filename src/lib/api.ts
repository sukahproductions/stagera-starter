// Typed reads from Stagera, through the local server. The browser never holds
// a token: it calls /api/stagera/<path> on this app and the server adds the
// sign-in. Types come from src/api/schema.d.ts (npm run gen:api).
import type { paths } from "../api/schema";
import type { Me } from "../api/shapes";

export class StageraError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const SIGNED_OUT_EVENT = "stagera:signed-out";
export const SESSION_CHANGED_EVENT = "stagera:session-changed";

/** Every call to this app's /api carries this header; the server refuses calls without it. */
export function starterFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(path, {
    ...init,
    credentials: "same-origin",
    headers: { "X-Starter": "1", Accept: "application/json", ...(init.headers as Record<string, string> | undefined) },
  });
}

export async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function errorFrom(status: number, body: unknown): StageraError {
  const error = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  const code = typeof error?.code === "string" ? error.code : `http_${status}`;
  const message = typeof error?.message === "string" ? error.message : code;
  return new StageraError(status, code, message);
}

export async function checked(response: Response): Promise<unknown> {
  const body = await readJson(response);
  if (!response.ok) {
    const error = errorFrom(response.status, body);
    if (error.code === "signed_out" || error.code === "app_access_revoked") {
      window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    } else if (error.code === "session_changed") {
      window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
    }
    throw error;
  }
  return body;
}

// ---- types derived from the generated schema ----

/** Every GET in the pinned spec, plus the hosted identity read. */
type Reads = paths & {
  "/me": { get: { parameters: { query?: never }; responses: { 200: { content: { "application/json": Me } } } } };
};
export type ReadPath = {
  [P in keyof Reads]: [Reads[P]["get"]] extends [never] ? never : [Reads[P]["get"]] extends [undefined] ? never : P;
}[keyof Reads];

type Get<P extends ReadPath> = NonNullable<Reads[P]["get"]>;
type QueryOf<P extends ReadPath> = Get<P> extends { parameters: { query?: infer Q } } ? ([Q] extends [never] ? undefined : Q) : undefined;
export type ReadResponse<P extends ReadPath> = Get<P> extends { responses: { 200: { content: { "application/json": infer R } } } }
  ? R
  : unknown;
type PathKeys<S> = S extends `${string}{${infer K}}${infer Rest}` ? K | PathKeys<Rest> : never;

export type ReadOptions<P extends ReadPath> = {
  params?: { [K in PathKeys<P>]: string };
  query?: QueryOf<P>;
};

function buildPath(path: string, params: Record<string, string> | undefined, query: object | undefined): string {
  const filled = path.replace(/\{([^}]+)\}/g, (_m, key: string) => {
    const value = params?.[key];
    if (value === undefined) throw new Error(`Missing path value: ${key}`);
    return encodeURIComponent(value);
  });
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) search.set(key, String(value));
  }
  const qs = search.toString();
  return `/api/stagera${filled}${qs ? `?${qs}` : ""}`;
}

/** A read whose reply shape the spec describes. */
export async function stageraGet<P extends ReadPath>(path: P, options: ReadOptions<P> = {}): Promise<ReadResponse<P>> {
  return stageraGetAs<ReadResponse<P>>(path, options as { params?: Record<string, string>; query?: object });
}

/**
 * A read whose reply the spec only calls "object". T comes from
 * src/api/shapes.ts, written from Stagera's API code; check it against a real
 * reply before relying on a field.
 */
export async function stageraGetAs<T>(path: ReadPath, options: { params?: Record<string, string>; query?: object } = {}): Promise<T> {
  let response: Response;
  try {
    response = await starterFetch(buildPath(path, options.params, options.query));
  } catch {
    throw new StageraError(0, "network", "network");
  }
  return (await checked(response)) as T;
}

export type CursorPage<T> = {
  data: T[];
  pagination?: { next_cursor?: string | null; has_more?: boolean };
};

/** A broken page must never look like an empty or complete result. */
export function nextCursor<T>(page: CursorPage<T>, seen: ReadonlySet<string>): string | null {
  const next = page?.pagination?.next_cursor;
  const more = page?.pagination?.has_more;
  if (!Array.isArray(page?.data) || typeof more !== "boolean" ||
      (more && (typeof next !== "string" || !next || seen.has(next))) ||
      (!more && next != null)) {
    throw new StageraError(502, "invalid_page", "invalid_page");
  }
  return next ?? null;
}

/** For lists that need every row. Use PagedList for interactive browsing. */
export async function readAllPages<T>(
  load: (cursor: string | undefined) => Promise<CursorPage<T>>,
  maxPages = 100,
): Promise<T[]> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page += 1) {
    const result = await load(cursor);
    const next = nextCursor(result, seen);
    rows.push(...result.data);
    if (!next) return rows;
    seen.add(next);
    cursor = next;
  }
  throw new StageraError(422, "result_too_large", "result_too_large");
}
