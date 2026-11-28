// Sign-in state lives outside the repo, in a per-user config folder.
// Sabotage for this group: in server/session-store.ts make isLink always
// return false. "refuses a session file that is a link" goes red. The folder
// is refused twice (isLink, then a real-directory check), so its sabotage
// breaks both: then "refuses a state folder that is a junction or symlink"
// goes red too.
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { productionConfig } from "../../server/config";
import { FileStore, StateFolderError } from "../../server/session-store";
import { stateDirFor } from "../../server/state-dir";

const repo = resolve(__dirname, "../..");
const cleanup: string[] = [];
afterEach(() => {
  for (const p of cleanup.splice(0)) rmSync(p, { recursive: true, force: true });
});

const session = { clientId: "c", accessToken: "a".repeat(20), refreshToken: "r".repeat(20), expiresAt: 1, scope: "openid" };

describe("where sign-in state lives", () => {
  it("uses the per-user config folder on each system, keyed by the repo path", () => {
    // Local, not roaming: the sign-in must not follow the user to other machines.
    const win = stateDirFor("C:\\work\\shop-app", {
      platform: "win32",
      env: { APPDATA: "C:\\Users\\pat\\AppData\\Roaming", LOCALAPPDATA: "C:\\Users\\pat\\AppData\\Local" },
      home: "C:\\Users\\pat",
    });
    expect(win).toMatch(/^C:\\Users\\pat\\AppData\\Local\\stagera-starter\\[0-9a-f]{16}$/);
    const winNoEnv = stateDirFor("C:\\work\\shop-app", { platform: "win32", env: {}, home: "C:\\Users\\pat" });
    expect(winNoEnv).toMatch(/^C:\\Users\\pat\\AppData\\Local\\stagera-starter\\[0-9a-f]{16}$/);
    const mac = stateDirFor("/Users/pat/shop-app", { platform: "darwin", env: {}, home: "/Users/pat" });
    expect(mac).toMatch(/^\/Users\/pat\/Library\/Application Support\/stagera-starter\/[0-9a-f]{16}$/);
    const linux = stateDirFor("/home/pat/shop-app", { platform: "linux", env: { XDG_CONFIG_HOME: "/home/pat/.cfg" }, home: "/home/pat" });
    expect(linux).toMatch(/^\/home\/pat\/\.cfg\/stagera-starter\/[0-9a-f]{16}$/);
    const linuxDefault = stateDirFor("/home/pat/shop-app", { platform: "linux", env: {}, home: "/home/pat" });
    expect(linuxDefault).toMatch(/^\/home\/pat\/\.config\/stagera-starter\/[0-9a-f]{16}$/);
    const other = stateDirFor("/home/pat/other-app", { platform: "linux", env: {}, home: "/home/pat" });
    expect(other).not.toBe(linuxDefault);
  });

  it("never keeps state inside the repo", () => {
    const dir = productionConfig(repo).stateDir;
    expect(resolve(dir).toLowerCase().startsWith(repo.toLowerCase())).toBe(false);
  });

  it("refuses a state folder that is a junction or symlink", () => {
    const base = mkdtempSync(join(tmpdir(), "starter-link-"));
    cleanup.push(base);
    const target = join(base, "elsewhere");
    mkdirSync(target);
    const linked = join(base, "state");
    symlinkSync(target, linked, process.platform === "win32" ? "junction" : "dir");
    const store = new FileStore(linked);
    expect(() => store.writeSession(session)).toThrow(StateFolderError);
    expect(store.readSession()).toBeNull();
    expect(existsSync(join(target, "session.json"))).toBe(false);
  });

  it("refuses a session file that is a link", () => {
    const base = mkdtempSync(join(tmpdir(), "starter-filelink-"));
    cleanup.push(base);
    const dir = join(base, "state");
    mkdirSync(dir);
    const outside = join(base, "outside.json");
    writeFileSync(outside, JSON.stringify(session));
    try {
      symlinkSync(outside, join(dir, "session.json"), "file");
    } catch {
      // Windows without symlink rights: a junction can only point at a folder.
      symlinkSync(base, join(dir, "session.json"), "junction");
    }
    const store = new FileStore(dir);
    expect(store.readSession()).toBeNull();
    expect(() => store.writeSession(session)).toThrow(StateFolderError);
  });
});
