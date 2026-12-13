import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { hostedConfig, testConfig } from "../../server/config";
import { HostedSessionManager } from "../../server/modes/hosted";
import { OAuthClient } from "../../server/oauth";
import { startFakeAuthServer, type FakeAuthServer } from "../fakes/fake-auth-server";
import { randomBytes } from "node:crypto";
import { startStarterServer, type RunningStarter } from "../../server/start";
import { startFakeStageraApi, type FakeStageraApi } from "../fakes/fake-stagera-api";
import type { IncomingMessage, ServerResponse } from "node:http";

describe("Hosted Mode Config Validation", () => {
  it("requires necessary environment variables", () => {
    expect(() => hostedConfig("/tmp", {} as unknown as NodeJS.ProcessEnv)).toThrow("STAGERA_CLIENT_ID is required");
    expect(() => hostedConfig("/tmp", { STAGERA_CLIENT_ID: "client1" } as unknown as NodeJS.ProcessEnv)).toThrow("STAGERA_REDIRECT_URI is required");
    expect(() => hostedConfig("/tmp", { STAGERA_CLIENT_ID: "c", STAGERA_REDIRECT_URI: "r", STAGERA_SESSION_SECRET: "short" } as unknown as NodeJS.ProcessEnv)).toThrow("must be at least 32 bytes long");
    
    const valid = hostedConfig("/tmp", {
      STAGERA_CLIENT_ID: "c",
      STAGERA_REDIRECT_URI: "http://localhost/callback",
      STAGERA_SESSION_SECRET: "01234567890123456789012345678912",
      PORT: "8080"
    });
    expect(valid.mode).toBe("hosted");
    expect(valid.port).toBe(8080);
  });
});

describe("HostedSessionManager", () => {
  let authServer: FakeAuthServer;
  let sessionSecret: string;
  let manager: HostedSessionManager;
  let oauth: OAuthClient;

  beforeEach(async () => {
    authServer = await startFakeAuthServer({ expiresIn: 3600 });
    sessionSecret = randomBytes(32).toString("hex");
    const config = testConfig({ 
      authServer: { issuer: authServer.issuer, ...authServer.endpoints },
      apiBase: "http://fake",
      stateDir: "/tmp"
    }) as unknown as import("../../server/config").StarterConfig;
    config.sessionSecret = sessionSecret;
    config.clientId = "client_hosted";
    authServer.clients.set("client_hosted", { clientId: "client_hosted", redirectUris: ["http://localhost:8080/callback"], clientName: "hosted" });
    config.redirectUri = "http://localhost:8080/callback";
    oauth = new OAuthClient(config);
    manager = new HostedSessionManager(oauth, config, () => Date.now());
  });

  afterEach(async () => {
    await authServer.close();
  });

  it("handles valid cookie session id round trip", async () => {
    let stateCookieVal = "";
    const res1 = { setHeader: (k: string, v: string) => { if (k === "Set-Cookie") stateCookieVal = v; } } as unknown as ServerResponse;
    const req1 = {} as unknown as IncomingMessage;
    const authUrl = await manager.startSignIn(req1, res1);
    
    const consent = await fetch(authUrl, { redirect: "manual" });
    const callback = new URL(consent.headers.get("location") ?? "");
    
    const rawStateCookie = stateCookieVal.split(";")[0]!.split("=")[1];
    const req2 = { headers: { cookie: `STAGERA_OAUTH_STATE=${rawStateCookie}` } } as unknown as IncomingMessage;
    let cookieVal = "";
    const res2 = { setHeader: (k: string, v: string) => { if (k === "Set-Cookie" && v.startsWith("STAGERA_SESSION=")) cookieVal = v; } } as unknown as ServerResponse;

    const result = await manager.completeSignIn(req2, res2, callback.searchParams);
    expect(result.ok).toBe(true);
    expect(cookieVal).toContain("STAGERA_SESSION=");
    
    const rawCookie = cookieVal.split(";")[0]!.split("=")[1];
    const req3 = { headers: { cookie: `STAGERA_SESSION=${rawCookie}` } } as unknown as IncomingMessage;
    expect(manager.signedIn(req3)).toBe(true);
  });

  it("rejects tampered cookies", async () => {
    let stateCookieVal = "";
    const res1 = { setHeader: (k: string, v: string) => { if (k === "Set-Cookie") stateCookieVal = v; } } as unknown as ServerResponse;
    const req1 = {} as unknown as IncomingMessage;
    const authUrl = await manager.startSignIn(req1, res1);
    const consent = await fetch(authUrl, { redirect: "manual" });
    const callback = new URL(consent.headers.get("location") ?? "");
    
    const rawStateCookie = stateCookieVal.split(";")[0]!.split("=")[1];
    const req2 = { headers: { cookie: `STAGERA_OAUTH_STATE=${rawStateCookie}` } } as unknown as IncomingMessage;
    let cookieVal = "";
    const res2 = { setHeader: (k: string, v: string) => { if (k === "Set-Cookie" && v.startsWith("STAGERA_SESSION=")) cookieVal = v; } } as unknown as ServerResponse;
    
    await manager.completeSignIn(req2, res2, callback.searchParams);
    
    const rawCookie = cookieVal.split(";")[0]!.split("=")[1];
    const req3 = { headers: { cookie: `STAGERA_SESSION=${rawCookie}TAMPERED` } } as unknown as IncomingMessage;
    expect(manager.signedIn(req3)).toBe(false);
  });

  it("rejects state mismatch on callback", async () => {
    const res = { setHeader: () => {} } as unknown as ServerResponse;
    const req = {} as unknown as IncomingMessage;
    const authUrl = await manager.startSignIn(req, res);
    const consent = await fetch(authUrl, { redirect: "manual" });
    const callback = new URL(consent.headers.get("location") ?? "");
    
    // 1. Missing cookie
    const result1 = await manager.completeSignIn({ headers: {} } as unknown as IncomingMessage, res, callback.searchParams);
    expect(result1.ok).toBe(false);
    expect((result1 as unknown as { code: string }).code).toBe("state_mismatch");

    // 2. Wrong cookie
    const result2 = await manager.completeSignIn({ headers: { cookie: "STAGERA_OAUTH_STATE=wrong" } } as unknown as IncomingMessage, res, callback.searchParams);
    expect(result2.ok).toBe(false);
    expect((result2 as unknown as { code: string }).code).toBe("state_mismatch");
  });

  it("consumes state once (no replay)", async () => {
    let stateCookieVal = "";
    const res = { setHeader: (k: string, v: string) => { if (k === "Set-Cookie") stateCookieVal = v; } } as unknown as ServerResponse;
    const req = {} as unknown as IncomingMessage;
    const authUrl = await manager.startSignIn(req, res);
    const consent = await fetch(authUrl, { redirect: "manual" });
    const callback = new URL(consent.headers.get("location") ?? "");
    
    const rawStateCookie = stateCookieVal.split(";")[0]!.split("=")[1];
    const req2 = { headers: { cookie: `STAGERA_OAUTH_STATE=${rawStateCookie}` } } as unknown as IncomingMessage;
    
    // First time succeeds
    const result1 = await manager.completeSignIn(req2, res, callback.searchParams);
    expect(result1.ok).toBe(true);
    
    // Second time fails
    const result2 = await manager.completeSignIn(req2, res, callback.searchParams);
    expect(result2.ok).toBe(false);
    expect((result2 as unknown as { code: string }).code).toBe("state_mismatch");
  });

  it("prunes expired sessions", async () => {
    let currentTime = 1000;
    const timeManager = new HostedSessionManager(oauth, (manager as unknown as { config: import("../../server/config").StarterConfig }).config, () => currentTime);
    
    let stateCookieVal = "";
    const res1 = { setHeader: (k: string, v: string) => { if (k === "Set-Cookie") stateCookieVal = v; } } as unknown as ServerResponse;
    const req1 = {} as unknown as IncomingMessage;
    const authUrl = await timeManager.startSignIn(req1, res1);
    const consent = await fetch(authUrl, { redirect: "manual" });
    const callback = new URL(consent.headers.get("location") ?? "");
    
    const rawStateCookie = stateCookieVal.split(";")[0]!.split("=")[1];
    const req2 = { headers: { cookie: `STAGERA_OAUTH_STATE=${rawStateCookie}` } } as unknown as IncomingMessage;
    let sessionCookieVal = "";
    const res2 = { setHeader: (k: string, v: string) => { if (k === "Set-Cookie" && v.startsWith("STAGERA_SESSION=")) sessionCookieVal = v; } } as unknown as ServerResponse;
    
    await timeManager.completeSignIn(req2, res2, callback.searchParams);
    
    const rawSessionCookie = sessionCookieVal.split(";")[0]!.split("=")[1];
    const req3 = { headers: { cookie: `STAGERA_SESSION=${rawSessionCookie}` } } as unknown as IncomingMessage;
    
    expect(timeManager.signedIn(req3)).toBe(true);

    // Idle timeout (12 hours)
    currentTime += 13 * 60 * 60 * 1000;
    expect(timeManager.signedIn(req3)).toBe(false); 
  });

  it("enforces max sessions cap", async () => {
    const timeManager = new HostedSessionManager(oauth, (manager as unknown as { config: import("../../server/config").StarterConfig }).config, () => Date.now());
    for (let i = 0; i < 10001; i++) {
       (timeManager as unknown as { store: Map<string, unknown> }).store.set(`id${i}`, {
         session: { clientId: "c", accessToken: "a", expiresAt: 0 },
         refreshFailures: 0,
         createdAt: i,
         lastAccessed: i
       });
    }
    (timeManager as unknown as { enforceMaxSize: () => void }).enforceMaxSize();
    expect((timeManager as unknown as { store: Map<string, unknown> }).store.size).toBeLessThanOrEqual(10000);
    expect((timeManager as unknown as { store: Map<string, unknown> }).store.has("id0")).toBe(false);
  });
});

describe("Hosted Mode Server Integration", () => {
  let authServer: FakeAuthServer;
  let stageraApi: FakeStageraApi;
  let app: RunningStarter;

  beforeEach(async () => {
    authServer = await startFakeAuthServer({ expiresIn: 3600 });
    stageraApi = await startFakeStageraApi(authServer.isValidAccessToken, { shop: true });
    
    const config = testConfig({ 
      authServer: { issuer: authServer.issuer, ...authServer.endpoints },
      apiBase: stageraApi.base,
      stateDir: "/tmp"
    }) as unknown as import("../../server/config").StarterConfig;
    config.mode = "hosted";
    config.sessionSecret = randomBytes(32).toString("hex");
    config.clientId = "client_hosted";
    authServer.clients.set("client_hosted", { clientId: "client_hosted", redirectUris: ["http://localhost:8080/callback"], clientName: "hosted" });
    config.redirectUri = "http://localhost:8080/callback";

    app = await startStarterServer(config, { pages: "none" });
  });

  afterEach(async () => {
    await app.close();
    await stageraApi.close();
    await authServer.close();
  });

  it("refuses actions in hosted mode", async () => {
    const prepRes = await fetch(`${app.url}/api/actions/prepare`, {
      method: "POST",
      headers: { "x-starter": "1", "origin": "http://localhost:8080" },
      body: JSON.stringify({ action: "crew.assign", input: {} })
    });
    expect(prepRes.status).toBe(403);
    expect(await prepRes.json()).toEqual({ error: { code: "forbidden", message: "Forbidden." } });

    const execRes = await fetch(`${app.url}/api/actions/execute`, {
      method: "POST",
      headers: { "x-starter": "1", "origin": "http://localhost:8080" },
      body: JSON.stringify({ prepared_id: "any" })
    });
    expect(execRes.status).toBe(403);
  });
});
