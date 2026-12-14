// `npm run dev:fake`: the real app against the made-up Stagera, no sign-in.
// Sabotage 1: in server/fake-mode.ts skip the automatic fake sign-in. "starts
// signed in and serves the three pages" goes red.
// Sabotage 2: in server/fake-mode.ts use productionConfig's state folder.
// "never touches the real state folder" goes red.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeMode, type FakeMode } from "../../server/fake-mode";
import { FAKE_EVENT_TODAY } from "../fakes/fake-shop";
import { cookieFor, STARTER_HEADER } from "../fakes/harness";

const root = resolve(__dirname, "../..");
const home = mkdtempSync(join(tmpdir(), "starter-fakehome-"));
const saved = { APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: process.env.HOME };
let fake: FakeMode;
let cookie = "";
beforeAll(async () => {
  // Wherever the real state folder would resolve now, it is inside `home`.
  Object.assign(process.env, { APPDATA: home, LOCALAPPDATA: home, XDG_CONFIG_HOME: home, HOME: home });
  fake = await startFakeMode({ port: 0, pages: "dev" });
  cookie = await cookieFor(fake.app);
}, 60_000);
afterAll(async () => {
  await fake.close();
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(home, { recursive: true, force: true });
});

const api = (path: string, init: RequestInit = {}) =>
  fetch(`${fake.app.url}${path}`, { ...init, headers: { ...STARTER_HEADER, Cookie: cookie, ...(init.headers as Record<string, string> | undefined) } });

describe("made-up data mode", () => {
  it("starts signed in and serves the three pages", async () => {
    const session = (await (await api("/api/session")).json()) as { signedIn: boolean; mode: string };
    expect(session).toMatchObject({ signedIn: true, mode: "fake" });
    for (const path of ["/", "/gear", `/jobs/${FAKE_EVENT_TODAY}`]) {
      const res = await fetch(`${fake.app.url}${path}`, { headers: { Cookie: cookie } });
      expect(res.status, path).toBe(200);
      expect(await res.text(), path).toContain('<div id="root">');
    }
    const settings = await api("/api/stagera/account_settings");
    expect(((await settings.json()) as { data: { company_name: string } }).data.company_name).toBe("Made-up Sound Co");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const slots = await api(`/api/stagera/shift_role_slots?start_date=${today}&end_date=${today}`);
    expect(((await slots.json()) as { data: unknown[] }).data.length).toBeGreaterThan(0);
  });

  it("never touches Stagera", () => {
    expect(fake.app.apiBase.startsWith("http://127.0.0.1:")).toBe(true);
  });

  it("never touches the real state folder", async () => {
    await api("/api/actions/prepare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "crew.assign", input: { slot_id: "00000000-0000-4000-8000-00000000a002", crew_member_id: "00000000-0000-4000-8000-00000000c001" } }),
    });
    expect(readdirSync(home)).toEqual([]);
  });

  it("explicit --fake wins over hosted settings and leaves the real state folder empty", async () => {
    const child = spawn(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "server/main.ts", "--fake"], {
      cwd: root,
      env: {
        ...process.env, APPDATA: home, LOCALAPPDATA: home, XDG_CONFIG_HOME: home, HOME: home, STAGERA_STARTER_PORT: "18733",
        STAGERA_CLIENT_ID: "demo", STAGERA_MODE: "hosted", STAGERA_REDIRECT_URI: "", STAGERA_SESSION_SECRET: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (d: Buffer) => (output += d.toString()));
    await new Promise<void>((done, fail) => {
      const timer = setTimeout(() => fail(new Error(`no link printed: ${output}`)), 30_000);
      child.stdout.on("data", () => {
        if (output.includes("?k=")) {
          clearTimeout(timer);
          done();
        }
      });
    });
    const link = /http:\/\/127\.0\.0\.1:18733\/\?k=[A-Za-z0-9_-]+/.exec(output)?.[0] ?? "";
    const login = await fetch(link, { redirect: "manual" });
    expect(login.status).toBe(200);
    child.kill();
    await new Promise((done) => child.on("exit", done));
    expect(readdirSync(home)).toEqual([]);
  }, 45_000);
});
