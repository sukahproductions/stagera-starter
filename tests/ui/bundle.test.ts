// Sabotage for this group: read `confirmation_token` from the prepare reply in
// src/lib/actions.tsx, or import anything from server/ into src/. "keeps
// tokens, confirmations and server code out of the browser bundle" goes red.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...filesUnder(full));
    else out.push(full);
  }
  return out;
}

const FORBIDDEN = [
  "access_token",
  "refresh_token",
  "confirmation_token",
  "code_verifier",
  "X-Stagera-Confirmation",
  "Idempotency-Key",
  ".stagera/",
  "session.json",
];

describe("the browser bundle", () => {
  it("keeps tokens, confirmations and server code out of the browser bundle", async () => {
    for (const file of filesUnder(join(root, "src"))) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/from\s+["'](?:\.\.\/)+server\//);
      expect(text, file).not.toMatch(/from\s+["']node:/);
    }
    const outDir = mkdtempSync(join(tmpdir(), "starter-bundle-"));
    try {
      await build({ root, logLevel: "silent", build: { outDir, emptyOutDir: true } });
      const bundle = filesUnder(outDir)
        .filter((f) => /\.(js|css|html)$/.test(f))
        .map((f) => readFileSync(f, "utf8"))
        .join("\n");
      expect(bundle.length).toBeGreaterThan(1000);
      for (const word of FORBIDDEN) expect(bundle, word).not.toContain(word);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 120_000);
});
