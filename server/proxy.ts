// Path checks for the read proxy. The browser asks for /api/stagera/<path>;
// only plain API paths pass (letters, digits, "_" and "-" between single
// slashes), never an action path, and the upstream URL is always built under
// the configured API base, so the proxy cannot be pointed anywhere else.
const SEGMENT = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_PATH = 512;
const MAX_QUERY = 2048;

export type PathCheck = { ok: true; path: string } | { ok: false; code: "invalid_path" | "not_a_read" };

export function validateReadPath(path: string): PathCheck {
  if (path.length === 0 || path.length > MAX_PATH || !path.startsWith("/")) return { ok: false, code: "invalid_path" };
  const segments = path.slice(1).split("/");
  if (segments.length === 0 || !segments.every((segment) => SEGMENT.test(segment))) {
    return { ok: false, code: "invalid_path" };
  }
  if (segments[0] === "actions") return { ok: false, code: "not_a_read" };
  return { ok: true, path };
}

export function validateQuery(search: string): boolean {
  if (search === "") return true;
  if (!search.startsWith("?") || search.length > MAX_QUERY || search.includes("#")) return false;
  // Every pair must parse; control characters are refused.
  const decoded = decodeURIComponentSafe(search);
  return decoded !== null && !hasControlCharacter(decoded);
}

function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function decodeURIComponentSafe(value: string): string | null {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    return null;
  }
}

export function upstreamUrl(apiBase: string, path: string, search: string): URL {
  const base = new URL(apiBase);
  const check = validateReadPath(path);
  if (!check.ok && check.code === "invalid_path") throw new Error("invalid_path");
  const url = new URL(`${base.pathname.replace(/\/$/, "")}${path}${search}`, base.origin);
  if (url.origin !== base.origin || !url.pathname.startsWith(`${base.pathname.replace(/\/$/, "")}/`)) {
    throw new Error("invalid_path");
  }
  return url;
}

/** The action path Stagera uses: crew.assign becomes /actions/crew/assign. */
export function actionPath(action: string, step: "prepare" | "execute"): string {
  return `/actions/${action.replaceAll(".", "/")}/${step}`;
}
