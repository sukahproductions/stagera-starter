// Real HTTP routes and local OAuth, with an injectable fake API. Delays use
// promises so the tests do not race timers on busy runners.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { testConfig } from "../../server/config";
import { startStarterServer, type StartOptions } from "../../server/start";
import { startFakeAuthServer } from "../fakes/fake-auth-server";
import { STARTER_HEADER } from "../fakes/harness";

export function barrier() {
  let release!: () => void;
  const wait = new Promise<void>((done) => { release = done; });
  return { wait, release };
}

type Options = {
  hosted?: boolean;
  hostedSessions?: StartOptions["hostedSessions"];
  beforeToken?: (grantType: string) => Promise<void>;
  api?: (path: string, request: RequestInit) => Response | Promise<Response>;
};

export async function fixture(options: Options = {}) {
  const auth = await startFakeAuthServer();
  const stateDir = mkdtempSync(join(tmpdir(), "starter-fixture-"));
  const actionsAllowlistPath = join(stateDir, "allowlist.json");
  writeFileSync(actionsAllowlistPath, JSON.stringify(["crew.assign", "quote.create", "event.create", "equipment.update"]));
  const clock = { now: Date.now() };
  const redirectUri = "https://shop.example/oauth/callback";
  const clientId = "demo";
  const config = testConfig({
    mode: options.hosted ? "hosted" : "live",
    apiBase: "https://fake.example",
    authServer: { issuer: auth.issuer, ...auth.endpoints },
    stateDir,
    actionsAllowlistPath,
    clientId,
    sessionSecret: randomBytes(32).toString("hex"),
    redirectUri,
  });
  auth.clients.set(clientId, { clientId, redirectUris: [redirectUri], clientName: "Test app" });
  const calls: string[] = [];
  const app = await startStarterServer(config, {
    now: () => clock.now,
    hostedSessions: options.hostedSessions,
    fetch: async (input, init = {}) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin === auth.url) {
        if (url.href === auth.endpoints.tokenEndpoint) {
          await options.beforeToken?.(new URLSearchParams(String(init.body)).get("grant_type") ?? "");
        }
        return fetch(input, init);
      }
      if (url.origin !== config.apiBase) throw new Error("Unexpected test host");
      const bearer = new Headers(init.headers).get("authorization")?.slice(7) ?? "";
      if (!auth.isValidAccessToken(bearer)) return Response.json({ error: { code: "invalid_credentials" } }, { status: 401 });
      calls.push(url.pathname);
      return options.api?.(url.pathname, init) ?? Response.json({ data: { name: "Sample" } });
    },
  });

  const cookie = (response: Response, name: string) =>
    response.headers.getSetCookie().find((value) => value.startsWith(name + "="))?.split(";")[0] ?? "";
  const local = options.hosted ? "" : cookie(await fetch(app.loginUrl), "starter_key");
  const request = (path: string, cookies = "", method = "GET", body?: unknown) => fetch(app.url + path, {
    method,
    redirect: "manual",
    headers: { ...STARTER_HEADER, Cookie: [local, cookies].filter(Boolean).join("; ") },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const begin = async (previous = "") => {
    const start = await request("/oauth/start", previous);
    const authorize = new URL(start.headers.get("location") ?? "");
    if (authorize.origin !== auth.url) throw new Error("Expected the fake authorization server");
    const consent = await fetch(authorize, { redirect: "manual" });
    const callback = new URL(consent.headers.get("location") ?? "");
    const cookies = [previous, cookie(start, "STAGERA_OAUTH_STATE")].filter(Boolean).join("; ");
    return { cookies, finish: (value = cookies) => request(callback.pathname + callback.search, value) };
  };
  const login = async (previous = "") => {
    const response = await (await begin(previous)).finish();
    const result = cookie(response, "STAGERA_SESSION");
    if (options.hosted && !result) throw new Error("Hosted sign-in did not set a session cookie");
    return result;
  };
  return {
    begin, login, request, calls, clock, auth, stateDir,
    close: async () => {
      await app.close();
      await auth.close();
      rmSync(stateDir, { recursive: true, force: true });
    },
  };
}
