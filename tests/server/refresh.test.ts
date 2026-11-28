// Sabotage for this group: set the refresh margin in server/auth.ts to 0 so a
// token is only refreshed after it has expired. "refreshes before expiry" goes
// red, and so does "refreshes once for calls made at the same time" (seen red
// 2026-11-27).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startHarness, type Harness } from "../fakes/harness";

let h: Harness | undefined;

afterEach(async () => {
  await h?.close();
  h = undefined;
});

function refreshRequests(harness: Harness): URLSearchParams[] {
  return harness.auth.tokenRequests.filter((r) => r.get("grant_type") === "refresh_token");
}

describe("token refresh", () => {
  it("refreshes before expiry and stores the rotated refresh token", async () => {
    h = await startHarness();
    await h.signIn();
    const before = JSON.parse(readFileSync(join(h.stateDir, "session.json"), "utf8")) as {
      refreshToken: string;
      expiresAt: number;
    };
    h.clock.now = before.expiresAt - 30_000;
    const read = await h.fetchApp("/api/stagera/account_settings");
    expect(read.status).toBe(200);
    expect(refreshRequests(h)).toHaveLength(1);
    expect(refreshRequests(h)[0]?.get("refresh_token")).toBe(before.refreshToken);
    const upstream = h.api.requests.filter((r) => r.path.endsWith("/account_settings"));
    expect(upstream).toHaveLength(1);
    const after = JSON.parse(readFileSync(join(h.stateDir, "session.json"), "utf8")) as {
      refreshToken: string;
    };
    expect(after.refreshToken).not.toBe(before.refreshToken);
  });

  it("refreshes once for calls made at the same time", async () => {
    h = await startHarness();
    await h.signIn();
    const session = JSON.parse(readFileSync(join(h.stateDir, "session.json"), "utf8")) as {
      expiresAt: number;
    };
    h.clock.now = session.expiresAt - 1_000;
    const results = await Promise.all([
      h.fetchApp("/api/stagera/account_settings"),
      h.fetchApp("/api/stagera/account_settings"),
      h.fetchApp("/api/stagera/events"),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(refreshRequests(h)).toHaveLength(1);
  });

  it("signs out cleanly when refresh is refused", async () => {
    h = await startHarness({ auth: { refreshFails: true } });
    await h.signIn();
    const session = JSON.parse(readFileSync(join(h.stateDir, "session.json"), "utf8")) as {
      expiresAt: number;
    };
    h.clock.now = session.expiresAt + 1_000;
    const read = await h.fetchApp("/api/stagera/account_settings");
    expect(read.status).toBe(401);
    expect(((await read.json()) as { error: { code: string } }).error.code).toBe("signed_out");
    const state = (await (await h.fetchApp("/api/session")).json()) as { signedIn: boolean };
    expect(state.signedIn).toBe(false);
  });

  it("refreshes and retries a read once when Stagera says the token is no longer good", async () => {
    h = await startHarness();
    await h.signIn();
    h.auth.expireAllAccessTokens();
    const read = await h.fetchApp("/api/stagera/account_settings");
    expect(read.status).toBe(200);
    expect(refreshRequests(h)).toHaveLength(1);
    const upstream = h.api.requests.filter((r) => r.path.endsWith("/account_settings"));
    expect(upstream).toHaveLength(2);
  });
});
