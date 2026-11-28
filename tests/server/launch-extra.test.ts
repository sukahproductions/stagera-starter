// The browser-open call main.ts makes, and a busy port.
// Sabotage 1: in server/open-link.ts make openOwnerLink pass app.loginUrl
// instead of the opener file. "main's browser call never receives the secret"
// goes red.
// Sabotage 2: in server/start.ts rethrow the raw listen error.
// "a busy port gives one plain sentence and a non-zero exit" goes red.
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openOwnerLink } from "../../server/open-link";
import { PortInUseError } from "../../server/start";
import { startHarness, type Harness } from "../fakes/harness";

const root = resolve(__dirname, "../..");
let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

describe("launching", () => {
  it("main's browser call never receives the secret", async () => {
    h = await startHarness();
    const secret = new URL(h.app.loginUrl).searchParams.get("k") ?? "";
    const calls: string[][] = [];
    const file = openOwnerLink(h.app, {
      platform: process.platform,
      spawn: (command, args) => {
        calls.push([command, ...args]);
        return { on: () => undefined, unref: () => undefined };
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.join(" ")).not.toContain(secret);
    expect(calls[0]?.join(" ")).toContain(file);
  });

  it("a busy port gives one plain sentence and a non-zero exit", async () => {
    const blocker = createServer();
    await new Promise<void>((done) => blocker.listen(18741, "127.0.0.1", () => done()));
    const home = mkdtempSync(join(tmpdir(), "starter-busy-"));
    try {
      const child = spawn(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "server/main.ts", "--fake"], {
        cwd: root,
        env: { ...process.env, APPDATA: home, LOCALAPPDATA: home, XDG_CONFIG_HOME: home, HOME: home, STAGERA_STARTER_PORT: "18741" },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let output = "";
      child.stdout.on("data", (d: Buffer) => (output += d.toString()));
      child.stderr.on("data", (d: Buffer) => (output += d.toString()));
      const code = await new Promise<number | null>((done) => child.on("exit", (c) => done(c)));
      expect(code).not.toBe(0);
      expect(output).toContain(new PortInUseError(18741).message);
      expect(output).toContain("Ctrl+C");
      expect(output).not.toMatch(/EADDRINUSE|\n\s+at /);
    } finally {
      blocker.close();
      rmSync(home, { recursive: true, force: true });
    }
  }, 40_000);
});
