// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AgentStatus } from "../../src/pages/AgentStatus";
import { ShopProvider, type ShopInfo } from "../../src/lib/shop";
import { navigation } from "../../src/routes";
import { starter } from "../../src/starter";
import { installFakeApi, type FakeBrowserApi } from "../fakes/fake-browser-api";

let api: FakeBrowserApi;
const defaults = starter.agentStatus;
const shop: ShopInfo = { mode: "live", name: "Demo", timezone: "UTC", now: () => new Date() };
const endpoint = "GET /api/stagera/agents";
const row = { key: "crew-booker", enabled: true, mode: "live", open_decisions: 1 };
function show(mode: string) {
  render(<ShopProvider value={{ ...shop, mode }}><AgentStatus /></ShopProvider>);
}

afterEach(() => {
  api?.restore();
  starter.agentStatus = defaults;
  cleanup();
});

it("requires opt-in and never mounts an agent read for hosted users", async () => {
  api = installFakeApi({});
  starter.agentStatus = false;
  expect(navigation(shop, "/agent-status").visible).toBeNull();
  starter.agentStatus = true;
  expect(navigation(shop, "/agent-status").visible?.nav).toBe("Agent status");
  const hosted = navigation({ ...shop, mode: "hosted" }, "/agent-status");
  expect(hosted.visible).toBeNull();
  show("hosted");
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(api.calls).toHaveLength(0);
});

it("shows five labeled samples without fetching or opening Stagera", async () => {
  api = installFakeApi({});
  show("fake");
  expect(await screen.findAllByRole("listitem")).toHaveLength(5);
  expect(screen.getByText(/Sample data only/)).toBeTruthy();
  expect(screen.getAllByText("Check settings in Stagera")).toHaveLength(2);
  expect(screen.queryByRole("link")).toBeNull();
  expect(api.calls).toHaveLength(0);
});

it("reports loading and avoids duplicate reads", () => {
  api = installFakeApi({ [endpoint]: "pending" });
  show("live");
  expect(screen.getByRole("status")).toBeTruthy();
  fireEvent.click(screen.getByRole("button"));
  expect(api.calls).toHaveLength(1);
});

it("replaces a denied read with an empty result and then current decisions", async () => {
  api = installFakeApi({ [endpoint]: { status: 403, body: {} } });
  show("live");
  expect((await screen.findByRole("alert")).textContent).toMatch(/access is unavailable/);
  api.set(endpoint, { body: { data: [] } });
  fireEvent.click(screen.getByRole("button"));
  await screen.findByText(/No marketplace agents/);
  api.set(endpoint, { body: { data: [row, { key: "another" }] } });
  fireEvent.click(screen.getByRole("button"));
  await screen.findByText("1 open decision");
  expect(screen.getByText("Live")).toBeTruthy();
  expect(screen.getAllByText("Not returned")).toHaveLength(4);
  expect(screen.getByRole("link").getAttribute("href")).toBe("https://app.stagera.ai/agents/decisions");
  expect(api.callsTo("GET", "/api/stagera/agents")).toHaveLength(3);
  expect(api.calls).toHaveLength(3);
});

it("rejects conflicting state and duplicate entries", async () => {
  api = installFakeApi({ [endpoint]: { body: { data: [{ ...row, enabled: false }] } } });
  show("live");
  await screen.findByRole("alert");
  api.set(endpoint, { body: { data: [row, row] } });
  fireEvent.click(screen.getByRole("button"));
  await screen.findByRole("alert");
  expect(screen.queryByRole("link")).toBeNull();
});
