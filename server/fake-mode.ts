// npm run dev:fake: the real app, against the in-process fake Stagera from
// tests/fakes, with made-up data. It signs itself in to the fake (no Stagera
// account, nothing leaves this computer) so pages can be seen and built
// before connecting.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeAuthServer } from "../tests/fakes/fake-auth-server";
import { startFakeStageraApi } from "../tests/fakes/fake-stagera-api";
import type { PagesMode } from "./app";
import { testConfig } from "./config";
import { startStarterServer, type RunningStarter } from "./start";

export type FakeMode = { app: RunningStarter; close: () => Promise<void> };

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

export async function startFakeMode(options: { port: number; pages: PagesMode }): Promise<FakeMode> {
  const auth = await startFakeAuthServer({ expiresIn: 24 * 3600 });
  const api = await startFakeStageraApi(auth.isValidAccessToken, { shop: true });
  const stateDir = mkdtempSync(join(tmpdir(), "stagera-starter-fake-"));
  const allowlist = join(stateDir, "actions.json");
  writeFileSync(allowlist, JSON.stringify(["crew.assign", "quote.create", "equipment.update", "event.create"]));
  const app = await startStarterServer(
    {
      ...testConfig({ apiBase: api.base, authServer: { issuer: auth.issuer, ...auth.endpoints }, stateDir }),
      port: options.port,
      mode: "fake",
      actionsAllowlistPath: allowlist,
    },
    { pages: options.pages, distDir: join(ROOT, "dist") },
  );
  // Sign in to the fake through the same code path a real sign-in uses.
  const authorize = await app.auth.startSignIn({} as import("node:http").IncomingMessage, {} as import("node:http").ServerResponse);
  const consent = await fetch(authorize, { redirect: "manual" });
  const callback = new URL(consent.headers.get("location") ?? "");
  const result = await app.auth.completeSignIn({} as import("node:http").IncomingMessage, {} as import("node:http").ServerResponse, callback.searchParams);
  if (!result.ok) throw new Error(`fake sign-in failed: ${result.code}`);
  return {
    app,
    close: async () => {
      await app.close();
      await api.close();
      await auth.close();
      rmSync(stateDir, { recursive: true, force: true });
    },
  };
}
