// Sabotage for this group: in server/session-store.ts drop the owner-only
// protection (no chmod and no icacls). "keeps the session file owner-only" goes
// red. A second sabotage, a console.log of the token response in
// server/oauth.ts, turns "never writes a token to a log line" red.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startHarness, type Harness } from "../fakes/harness";

const repoRoot = resolve(__dirname, "../..");
let h: Harness;

beforeEach(async () => {
  h = await startHarness({ auth: { expiresIn: 30 } });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await h.close();
});

function windowsAces(file: string): string[] {
  const out = execFileSync("icacls", [file], { encoding: "utf8" });
  return out
    .split(/\r?\n/)
    .map((line) => line.replace(file, "").trim())
    .filter((line) => /:\(/.test(line));
}

describe("token storage", () => {
  it("keeps the session file owner-only", async () => {
    await h.signIn();
    const file = join(h.stateDir, "session.json");
    expect(existsSync(file)).toBe(true);
    if (process.platform === "win32") {
      const aces = windowsAces(file);
      expect(aces).toHaveLength(1);
      const user = (process.env.USERNAME ?? "").toLowerCase();
      expect(aces[0]?.toLowerCase()).toContain(`${user}:`);
      expect(aces[0]).toContain("(F)");
      expect(aces[0]).not.toContain("(I)");
    } else {
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(statSync(h.stateDir).mode & 0o777).toBe(0o700);
    }
  });

  it("keeps .stagera and env files out of git", () => {
    for (const path of [".stagera/session.json", ".stagera/client.json", ".env", ".env.local"]) {
      const result = spawnSync("git", ["check-ignore", "-q", path], { cwd: repoRoot });
      expect(result.status, path).toBe(0);
    }
  });

  it("survives a restart of the local server", async () => {
    await h.signIn();
    await h.restart();
    const session = (await (await h.fetchApp("/api/session")).json()) as { signedIn: boolean };
    expect(session.signedIn).toBe(true);
  });

  it("deletes the file on sign-out and stops forwarding", async () => {
    await h.signIn();
    const out = await h.fetchApp("/api/signout", { method: "POST" });
    expect(out.status).toBe(200);
    expect(existsSync(join(h.stateDir, "session.json"))).toBe(false);
    const read = await h.fetchApp("/api/stagera/account_settings");
    expect(read.status).toBe(401);
    const body = (await read.json()) as { error: { code: string } };
    expect(body.error.code).toBe("signed_out");
  });

  it("never sends a token to the browser", async () => {
    await h.signIn();
    const bodies = [
      await (await h.fetchApp("/api/session")).text(),
      await (await h.fetchApp("/api/stagera/account_settings")).text(),
      await (
        await h.fetchApp("/api/actions/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "crew.assign",
            input: {
              slot_id: "8f7c2c1e-1111-4a2b-9c3d-000000000001",
              crew_member_id: "8f7c2c1e-2222-4a2b-9c3d-000000000002",
            },
          }),
        })
      ).text(),
    ];
    const secrets = [...h.auth.issuedSecrets(), ...h.api.confirmations.keys()];
    expect(secrets.length).toBeGreaterThan(2);
    for (const body of bodies) {
      for (const secret of secrets) expect(body).not.toContain(secret);
    }
  });

  it("never writes a token to a log line", async () => {
    const lines: string[] = [];
    const capture = (chunk: unknown) => {
      lines.push(String(chunk));
      return true;
    };
    vi.spyOn(process.stdout, "write").mockImplementation(capture);
    vi.spyOn(process.stderr, "write").mockImplementation(capture);
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
      });
    }
    await h.signIn();
    await h.fetchApp("/api/stagera/account_settings");
    h.auth.expireAllAccessTokens();
    await h.fetchApp("/api/stagera/account_settings");
    await h.fetchApp("/api/signout", { method: "POST" });
    vi.restoreAllMocks();

    expect(lines.length).toBeGreaterThan(0);
    const all = lines.join("\n");
    for (const secret of h.auth.issuedSecrets()) expect(all).not.toContain(secret);
    expect(all).not.toMatch(/code_verifier|refresh_token|Bearer /);
  });

  it("stores only what refresh needs, and no token in the client file", async () => {
    await h.signIn();
    const raw = readFileSync(join(h.stateDir, "session.json"), "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual([
      "accessToken",
      "clientId",
      "expiresAt",
      "refreshToken",
      "scope",
    ]);
    expect(existsSync(join(h.stateDir, "client.json"))).toBe(true);
    const client = readFileSync(join(h.stateDir, "client.json"), "utf8");
    for (const secret of h.auth.issuedSecrets()) expect(client).not.toContain(secret);
  });
});
