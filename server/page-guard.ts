// What the page server may answer. Everything that is not the app itself is
// refused before Vite (dev) or the dist/ files (start) ever see it: dot files
// and folders, Vite's /@fs/ escape hatch, server code, node_modules internals,
// and any path with "..", an encoded dot, slash or backslash, or a double
// slash. Only the app's own files and the page addresses are allowed.
const ALLOWED_PREFIXES = [
  "/src/",
  "/assets/",
  "/@vite/client",
  "/@vite/env",
  "/@react-refresh",
  "/@id/",
  // Vite's pre-bundled dependencies (react, react-dom) live here in dev.
  "/node_modules/.vite/deps/",
  "/node_modules/vite/dist/client/",
];
// The pinned action list is imported by src/lib/actions.tsx; in dev Vite serves it here.
const ALLOWED_EXACT = new Set(["/", "/index.html", "/favicon.ico", "/spec/actions.json"]);
const PAGE_SEGMENT = /^[A-Za-z0-9_-]{1,128}$/;

export function isRefusedPagePath(rawPath: string): boolean {
  const lower = rawPath.toLowerCase();
  if (
    rawPath.includes("..") ||
    rawPath.includes("\\") ||
    rawPath.includes("//") ||
    /%2e|%2f|%5c|%00/.test(lower) ||
    rawPath.startsWith("/.") ||
    (rawPath.includes("/.") && !rawPath.startsWith("/node_modules/.vite/deps/")) ||
    lower.startsWith("/@fs") ||
    lower.startsWith("/server") ||
    lower.startsWith("/tests") ||
    lower.startsWith("/scripts") ||
    (lower.startsWith("/node_modules/") && !ALLOWED_PREFIXES.some((p) => lower.startsWith(p)))
  ) {
    return true;
  }
  if (ALLOWED_EXACT.has(rawPath)) return false;
  if (ALLOWED_PREFIXES.some((prefix) => rawPath.startsWith(prefix))) return false;
  // A page address such as /gear or /jobs/<id>: answered with index.html.
  const segments = rawPath.slice(1).split("/");
  return !segments.every((segment) => PAGE_SEGMENT.test(segment));
}
