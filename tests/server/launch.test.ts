// How the one-time link reaches the owner's browser.
// Sabotage 1: in server/open-link.ts make loginLinkPolicy always "print".
// "refuses to print the link without a terminal" and "npm run dev without a
// terminal exits without the link" go red.
// Sabotage 2: in server/open-link.ts pass the link itself to the browser
// command. "never puts the secret in a spawned command" goes red.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { browserCommand, loginLinkPolicy, openInBrowser } from "../../server/open-link";
import { startHarness, type Harness } from "../fakes/harness";

const root = resolve(__dirname, "../..");
let h: Harness | undefined;
const scratch: string[] = [];
afterEach(async () => {
  await h?.close();
  h = undefined;
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

function secretOf(url: string): string {
  return new URL(url).searchParams.get("k") ?? "";
}

describe("the one-time link", () => {
  it("refuses to print the link without a terminal, except for made-up data", () => {
    expect(loginLinkPolicy({ fake: false, stdoutIsTTY: false })).toBe("refuse");
    expect(loginLinkPolicy({ fake: false, stdoutIsTTY: true })).toBe("print");
    expect(loginLinkPolicy({ fake: true, stdoutIsTTY: false })).toBe("print");
  });

  it("npm run dev without a terminal exits without the link", async () => {
    const home = mkdtempSync(join(tmpdir(), "starter-notty-"));
    scratch.push(home);
    const child = spawn(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "server/main.ts", "--dev", "--no-open"], {
      cwd: root,
      env: { ...process.env, APPDATA: home, LOCALAPPDATA: home, XDG_CONFIG_HOME: home, HOME: home, STAGERA_STARTER_PORT: "18731" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (d: Buffer) => (output += d.toString()));
    child.stderr.on("data", (d: Buffer) => (output += d.toString()));
    const code = await new Promise<number | null>((done) => {
      const timer = setTimeout(() => {
        child.kill();
        done(null);
      }, 30_000);
      child.on("exit", (c) => {
        clearTimeout(timer);
        done(c);
      });
    });
    expect(code).not.toBe(0);
    expect(code).not.toBeNull();
    expect(output).toContain("real terminal");
    expect(output).not.toContain("?k=");
  }, 40_000);

  it("opens an owner-only file, never the link, and deletes the file once used", async () => {
    h = await startHarness();
    const file = h.app.writeOpenerFile();
    expect(dirname(file)).toBe(h.stateDir);
    const page = readFileSync(file, "utf8");
    expect(page).toContain('name="referrer" content="no-referrer"');
    expect(page).toContain(`http-equiv="refresh" content="0;url=${h.app.loginUrl}"`);
    if (process.platform === "win32") {
      const aces = execFileSync("icacls", [file], { encoding: "utf8" }).split(/\r?\n/).filter((l) => /:\(/.test(l));
      expect(aces).toHaveLength(1);
    } else {
      expect(statSync(file).mode & 0o777).toBe(0o600);
    }
    const used = await fetch(h.app.loginUrl, { redirect: "manual" });
    expect(used.status).toBe(200);
    expect(existsSync(file)).toBe(false);
    const second = h.app.writeOpenerFile();
    await h.app.close();
    expect(existsSync(second)).toBe(false);
    await h.restart();
    expect(readdirSync(h.stateDir).filter((f) => f.startsWith("open-"))).toEqual([]);
  });

  it("never puts the secret in a spawned command", async () => {
    h = await startHarness();
    const secret = secretOf(h.app.loginUrl);
    const file = h.app.writeOpenerFile();
    for (const platform of ["win32", "darwin", "linux"] as const) {
      const [command, args] = browserCommand(file, platform);
      expect([command, ...args].join(" "), platform).not.toContain(secret);
      expect(args.join(" "), platform).toContain(file);
    }
    const calls: string[][] = [];
    openInBrowser(file, {
      platform: process.platform,
      spawn: (command, args) => {
        calls.push([command, ...args]);
        return { on: () => undefined, unref: () => undefined };
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.join(" ")).not.toContain(secret);
  });
});
