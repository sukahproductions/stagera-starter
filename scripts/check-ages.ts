// npm run check:ages   (needs the network, so it is not part of npm run check)
//
// Fails if any package in package-lock.json, direct or transitive, was
// published less than MIN_AGE_DAYS before the lockfile's own commit (or now,
// when the lockfile has changes not yet committed). New releases are where
// hijacked packages show up first; a week gives the registry and the
// community time to catch them. Publish times come from the npm registry and
// are cached in node_modules/.cache/stagera-check-ages.json.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const MIN_AGE_DAYS = 7;
const CONCURRENCY = 12;

type Lock = { packages: Record<string, { name?: string; version?: string; link?: boolean; inBundle?: boolean }> };
export type Entry = { name: string; version: string };
export type Young = Entry & { published: string | null };
type Times = Record<string, Record<string, string>>;

/** Each package and version in the lockfile once, without the root, links and bundled copies. */
export function lockEntries(lock: Lock): Entry[] {
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const [path, info] of Object.entries(lock.packages)) {
    if (!path || !info.version || info.link || info.inBundle) continue;
    const name = path.split("node_modules/").pop() ?? "";
    const key = `${name}@${info.version}`;
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push({ name, version: info.version });
  }
  return out;
}

/** The packages published after `reference` minus MIN_AGE_DAYS, or with no known publish time. */
export function youngPackages(entries: Entry[], times: Times, reference: Date): Young[] {
  const cutoff = reference.getTime() - MIN_AGE_DAYS * 24 * 3600 * 1000;
  const out: Young[] = [];
  for (const entry of entries) {
    const published = times[entry.name]?.[entry.version] ?? null;
    if (published === null || Date.parse(published) > cutoff) out.push({ ...entry, published });
  }
  return out;
}

function lockReference(root: string): Date {
  try {
    const dirty = execFileSync("git", ["status", "--porcelain", "--", "package-lock.json"], { cwd: root, encoding: "utf8" }).trim();
    if (dirty) return new Date();
    const date = execFileSync("git", ["log", "-1", "--format=%cI", "--", "package-lock.json"], { cwd: root, encoding: "utf8" }).trim();
    return date ? new Date(date) : new Date();
  } catch {
    return new Date();
  }
}

async function publishTimes(entries: Entry[], cacheFile: string): Promise<{ times: Times; failed: string[] }> {
  const times: Times = existsSync(cacheFile) ? (JSON.parse(readFileSync(cacheFile, "utf8")) as Times) : {};
  const names = [...new Set(entries.filter((e) => !times[e.name]?.[e.version]).map((e) => e.name))];
  const failed: string[] = [];
  const queue = [...names];
  const worker = async () => {
    for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
      try {
        const res = await fetch(`https://registry.npmjs.org/${name.replace("/", "%2f")}`, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(20_000),
        });
        const body = (await res.json()) as { time?: Record<string, string> };
        if (!res.ok || !body.time) throw new Error(`HTTP ${res.status}`);
        times[name] = body.time;
      } catch {
        failed.push(name);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  mkdirSync(dirname(cacheFile), { recursive: true });
  writeFileSync(cacheFile, JSON.stringify(times));
  return { times, failed };
}

async function main(): Promise<void> {
  const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
  const lock = JSON.parse(readFileSync(resolve(root, "package-lock.json"), "utf8")) as Lock;
  const entries = lockEntries(lock);
  const reference = lockReference(root);
  const { times, failed } = await publishTimes(entries, resolve(root, "node_modules/.cache/stagera-check-ages.json"));
  const young = youngPackages(entries, times, reference);
  const newest = entries
    .map((e) => times[e.name]?.[e.version])
    .filter((t): t is string => typeof t === "string")
    .sort()
    .pop();
  console.log(`${entries.length} packages checked against ${reference.toISOString()} minus ${MIN_AGE_DAYS} days.`);
  console.log(`Newest publish date in the lockfile: ${newest ?? "unknown"}.`);
  if (failed.length) console.log(`Could not look up: ${failed.join(", ")}`);
  if (young.length) {
    for (const y of young) console.error(`Too new or undated: ${y.name}@${y.version} ${y.published ?? "(no publish time)"}`);
    process.exit(1);
  }
  console.log("All packages are old enough.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
