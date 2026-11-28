// Sabotages for this file, each run once:
// (1) import a package that is not in package.json (for example `import "zod"`
//     in src/lib/dates.ts): "every import resolves from this repo's own
//     node_modules" goes red, which is the C:\node_modules trap.
// (2) add a fetch of the execute route to src/pages/TodayPage.tsx: "only
//     src/lib/actions.tsx can reach the execute route" goes red.
// (3) read document.cookie in src/App.tsx: "no browser code reads cookies"
//     goes red.
// (4) listen on 0.0.0.0 in server/start.ts: "the server listens on 127.0.0.1
//     only" goes red.
// (5) answer OPTIONS with Access-Control-Allow-Origin in server/app.ts: "no
//     response carries a CORS allow header" goes red.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkDependencies } from "../../scripts/check-deps";
import { startHarness } from "../fakes/harness";

const root = resolve(__dirname, "../..");
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", ".stagera", "coverage"]);
// Stagera's own spec, pinned verbatim; its wording is not this repo's.
const VERBATIM = new Set(["spec/openapi.json"]);

function repoFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (SKIP_DIRS.has(name)) continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(relative(root, full).replaceAll("\\", "/"));
    }
  };
  walk(root);
  return out.filter((f) => !/\.(png|ico|jpg|jpeg|gif|woff2?)$/.test(f) && f !== "package-lock.json");
}

export const CUSTOMER_FACING = [
  "README.md",
  "PROMPT.md",
  "CLAUDE.md",
  "llms.txt",
  "docs/ai-context.md",
  "src/copy.ts",
  "server/messages.ts",
  "index.html",
];

describe("repo hygiene", () => {
  it("has no em dashes anywhere", () => {
    for (const file of repoFiles()) {
      if (VERBATIM.has(file)) continue;
      expect(readFileSync(resolve(root, file), "utf8").includes("\u2014"), file).toBe(false);
    }
  });

  it("marks every customer-facing file as draft copy", () => {
    for (const file of CUSTOMER_FACING) {
      if (file === "index.html") continue;
      const head = readFileSync(resolve(root, file), "utf8").split("\n").slice(0, 3).join("\n");
      expect(head, file).toMatch(/DRAFT COPY \(Cruz\)/);
    }
  });

  it("uses the shop's words, and states no price or ownership", () => {
    for (const file of CUSTOMER_FACING) {
      const text = readFileSync(resolve(root, file), "utf8");
      const prose = file === "docs/ai-context.md" || file === "llms.txt" ? text.split("\n## ")[0] ?? "" : text;
      expect(prose, file).not.toMatch(/\bscreens?\b|\bwidgets?\b|\bwall ?boards?\b/i);
      expect(prose, file).not.toMatch(/\$\s?\d/);
      expect(prose, file).not.toMatch(/\byou own\b|\byours to keep\b|\bownership\b/i);
    }
  });

  it("has no keys or tokens and no `any`", () => {
    for (const file of repoFiles()) {
      if (VERBATIM.has(file)) continue;
      const text = readFileSync(resolve(root, file), "utf8");
      expect(text, file).not.toMatch(/stg_(live|test)_[A-Za-z0-9_-]{16,}|sb_secret_[A-Za-z0-9_-]{8,}|sk_live_[A-Za-z0-9]{8,}/);
      expect(text, file).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/);
      if (/\.(ts|tsx)$/.test(file) && !file.endsWith("schema.d.ts") && !file.endsWith("hygiene.test.ts")) {
        expect(text, file).not.toMatch(/:\s*any\b|\bas any\b|<any>/);
      }
    }
  });

  it("every import resolves from this repo's own node_modules", () => {
    const report = checkDependencies(root);
    expect(report.undeclared).toEqual([]);
    expect(report.resolvedOutside).toEqual([]);
    expect(report.checked).toBeGreaterThan(10);
  });

  it("only src/lib/actions.tsx can reach the execute route", () => {
    for (const file of repoFiles().filter((f) => f.startsWith("src/"))) {
      const text = readFileSync(resolve(root, file), "utf8");
      if (file !== "src/lib/actions.tsx") expect(text, file).not.toMatch(/actions\/execute/);
      if (file !== "src/lib/api.ts") expect(text, file).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|sendBeacon/);
    }
  });

  it("no browser code reads cookies", () => {
    for (const file of repoFiles().filter((f) => f.startsWith("src/"))) {
      expect(readFileSync(resolve(root, file), "utf8"), file).not.toMatch(/document\.cookie/);
    }
  });

  it("the server listens on 127.0.0.1 only", async () => {
    const h = await startHarness();
    try {
      expect(h.app.address).toBe("127.0.0.1");
    } finally {
      await h.close();
    }
  });

  it("no response carries a CORS allow header", async () => {
    const h = await startHarness();
    try {
      await h.signIn();
      const origin = { Origin: "http://localhost:5173" };
      const preflight = { ...origin, "Access-Control-Request-Method": "POST" };
      const replies = [
        await h.fetchApp("/api/session", { headers: origin }),
        await h.fetchApp("/api/stagera/account_settings", { headers: origin }),
        await h.fetchApp("/api/actions/prepare", { method: "OPTIONS", headers: preflight }),
        await h.fetchApp("/api/actions/execute", { method: "OPTIONS", headers: preflight }),
        await fetch(`${h.app.url}/api/session`, { method: "OPTIONS", headers: preflight }),
        await fetch(h.app.loginUrl, { redirect: "manual", headers: origin }),
      ];
      for (const res of replies) {
        const names = [...res.headers.keys()].filter((n) => n.startsWith("access-control-allow"));
        expect(names, res.url).toEqual([]);
      }
    } finally {
      await h.close();
    }
  });
});
