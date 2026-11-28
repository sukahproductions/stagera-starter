// Starts the starter's local server against the fake authorization server and
// the fake Stagera API, with its own temporary state folder and allowlist.
// It opens the one-time link first, so every call carries the local cookie.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startStarterServer, type RunningStarter } from "../../server/start";
import { testConfig, type StarterConfig } from "../../server/config";
import { startFakeAuthServer, type FakeAuthOptions, type FakeAuthServer } from "./fake-auth-server";
import { startFakeStageraApi, type FakeApiOptions, type FakeStageraApi } from "./fake-stagera-api";

export const STARTER_HEADER = { "X-Starter": "1" } as const;

export type Harness = {
  auth: FakeAuthServer;
  api: FakeStageraApi;
  app: RunningStarter;
  stateDir: string;
  allowlistPath: string;
  clock: { now: number };
  cookie: () => string;
  /** A call to this app with the starter header and the local cookie. */
  fetchApp: (path: string, init?: RequestInit) => Promise<Response>;
  signIn: () => Promise<Response>;
  callbackUrl: () => Promise<URL>;
  restart: () => Promise<void>;
  close: () => Promise<void>;
};

export type HarnessOptions = {
  auth?: FakeAuthOptions;
  api?: FakeApiOptions;
  config?: Partial<Pick<StarterConfig, "upstreamTimeoutMs" | "maxUpstreamBytes">>;
  enabledActions?: unknown;
};

/** Where a sign-in callback sends the browser: a same-origin refresh page, or a redirect. */
export async function landing(res: Response): Promise<string | null> {
  if (res.status === 302) return res.headers.get("location");
  const body = await res.text();
  const match = /http-equiv="refresh" content="0;url=([^"]+)"/.exec(body);
  return match?.[1]?.replaceAll("&amp;", "&") ?? null;
}

export async function cookieFor(app: RunningStarter): Promise<string> {
  // Right after a restart on the same port, a pooled connection can be stale.
  const res = await fetch(app.loginUrl, { redirect: "manual" }).catch(() => fetch(app.loginUrl, { redirect: "manual" }));
  const set = res.headers.get("set-cookie") ?? "";
  const pair = set.split(";")[0] ?? "";
  if (res.status !== 200 || !pair.includes("=")) throw new Error(`login link failed ${res.status}`);
  return pair;
}

export async function startHarness(options: HarnessOptions = {}): Promise<Harness> {
  const auth = await startFakeAuthServer(options.auth);
  const api = await startFakeStageraApi(auth.isValidAccessToken, options.api);
  const stateDir = mkdtempSync(join(tmpdir(), "starter-state-"));
  const allowlistPath = join(stateDir, "..", `${stateDir.split(/[\\/]/).pop() ?? "x"}-actions.json`);
  writeFileSync(allowlistPath, JSON.stringify(options.enabledActions ?? ["crew.assign"]));
  const clock = { now: Date.now() };
  const config = testConfig({
    apiBase: api.base,
    authServer: { issuer: auth.issuer, ...auth.endpoints },
    stateDir,
    actionsAllowlistPath: allowlistPath,
    ...options.config,
  });
  const boot = (port: number) => startStarterServer({ ...config, port }, { now: () => clock.now });
  let app = await boot(0);
  let cookie = await cookieFor(app);

  const harness: Harness = {
    auth,
    api,
    get app() {
      return app;
    },
    stateDir,
    allowlistPath,
    clock,
    cookie: () => cookie,
    fetchApp: (path, init = {}) =>
      fetch(`${app.url}${path}`, {
        redirect: "manual",
        ...init,
        headers: { ...STARTER_HEADER, Cookie: cookie, ...(init.headers as Record<string, string> | undefined) },
      }),
    callbackUrl: async () => {
      const start = await fetch(`${app.url}/oauth/start`, { redirect: "manual", headers: { Cookie: cookie } });
      const authorize = start.headers.get("location");
      if (start.status !== 302 || !authorize) throw new Error(`start failed ${start.status}`);
      const consent = await fetch(authorize, { redirect: "manual" });
      const callback = consent.headers.get("location");
      if (consent.status !== 302 || !callback) throw new Error(`authorize failed ${consent.status}`);
      return new URL(callback);
    },
    signIn: async () => {
      const callback = await harness.callbackUrl();
      // The callback arrives from Stagera's site, so it carries no cookie.
      return fetch(callback, { redirect: "manual" });
    },
    restart: async () => {
      const port = app.port;
      await app.close();
      app = await boot(port);
      cookie = await cookieFor(app);
    },
    close: async () => {
      await app.close();
      await api.close();
      await auth.close();
      rmSync(stateDir, { recursive: true, force: true });
      rmSync(allowlistPath, { force: true });
    },
  };
  return harness;
}
