// @vitest-environment jsdom
// Sabotage for this group: in src/App.tsx skip the session check and render
// the pages straight away. "asks to connect when signed out" goes red.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../src/App";
import { copy } from "../../src/copy";
import { installFakeApi, type FakeBrowserApi } from "../fakes/fake-browser-api";
import { slotsForToday } from "../fakes/fixtures";

let api: FakeBrowserApi | undefined;

afterEach(() => {
  cleanup();
  api?.restore();
  api = undefined;
  window.history.replaceState(null, "", "/");
});

describe("the app shell", () => {
  it("asks to connect when signed out", async () => {
    api = installFakeApi({ "GET /api/session": { body: { signedIn: false, expiresAt: null, mode: "live" } } });
    render(<App />);
    const link = await screen.findByRole("link", { name: copy.signIn.button });
    expect(link.getAttribute("href")).toBe("/oauth/start");
    expect(api.callsTo("GET", "/api/stagera/account_settings")).toHaveLength(0);
  });

  it("shows a sign-in problem passed back from the callback", async () => {
    window.history.replaceState(null, "", "/?signin_error=state_mismatch");
    api = installFakeApi({ "GET /api/session": { body: { signedIn: false, expiresAt: null, mode: "live" } } });
    render(<App />);
    expect(await screen.findByText(copy.signIn.errors.state_mismatch)).toBeTruthy();
  });

  it("shows the shop name from Stagera and signs out", async () => {
    window.history.replaceState(null, "", "/today");
    api = installFakeApi({
      "GET /api/session": { body: { signedIn: true, expiresAt: Date.now() + 3_600_000, mode: "live" } },
      "GET /api/stagera/account_settings": {
        body: { data: { company_name: "Fake Sound Co", timezone: "America/Chicago" } },
      },
      "GET /api/stagera/shift_role_slots": { body: { ...slotsForToday, data: [], events: [] } },
      "POST /api/signout": { body: { signedIn: false } },
    });
    render(<App />);
    expect(await screen.findByText("Fake Sound Co")).toBeTruthy();
    expect(await screen.findByText(copy.today.empty)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: copy.topBar.signOut }));
    await waitFor(() => expect(api?.callsTo("POST", "/api/signout")).toHaveLength(1));
    expect(await screen.findByRole("link", { name: copy.signIn.button })).toBeTruthy();
  });

  it("opens a job from its address", async () => {
    window.history.replaceState(null, "", "/jobs/not-a-real-id");
    api = installFakeApi({
      "GET /api/session": { body: { signedIn: true, expiresAt: Date.now() + 3_600_000, mode: "live" } },
      "GET /api/stagera/account_settings": {
        body: { data: { company_name: "Fake Sound Co", timezone: "America/Chicago" } },
      },
    });
    render(<App />);
    expect(await screen.findByText(copy.states.errorTitle)).toBeTruthy();
  });
});

// Sabotage for this group: in src/components/States.tsx drop the Reconnect
// button. "offers a reconnect button that signs out only on click" goes red.
// Second sabotage: drop the made-up data banner in src/App.tsx.
describe("failures and modes", () => {
  it("offers a reconnect button that signs out only on click", async () => {
    window.history.replaceState(null, "", "/today");
    api = installFakeApi({
      "GET /api/session": { body: { signedIn: true, expiresAt: Date.now() + 3_600_000, reconnect: true, mode: "live" } },
      "GET /api/stagera/account_settings": { body: { data: { company_name: "Fake Sound Co", timezone: "America/Chicago" } } },
      "GET /api/stagera/shift_role_slots": {
        status: 503,
        body: { error: { code: "reconnect_suggested", message: "x" } },
      },
      "POST /api/signout": { body: { signedIn: false } },
    });
    render(<App />);
    expect(await screen.findByText(copy.errors.reconnect_suggested)).toBeTruthy();
    expect(api.callsTo("POST", "/api/signout")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: copy.states.reconnect }));
    await waitFor(() => expect(api?.callsTo("POST", "/api/signout")).toHaveLength(1));
    expect(await screen.findByRole("link", { name: copy.signIn.button })).toBeTruthy();
  });

  it("shows the made-up data banner in fake mode", async () => {
    api = installFakeApi({
      "GET /api/session": { body: { signedIn: true, expiresAt: Date.now() + 3_600_000, reconnect: false, mode: "fake" } },
      "GET /api/stagera/account_settings": { body: { data: { company_name: "Made-up Sound Co", timezone: "America/Chicago" } } },
      "GET /api/stagera/shift_role_slots": { body: { ...slotsForToday, data: [], events: [] } },
    });
    render(<App />);
    expect(await screen.findByText(copy.fakeBanner)).toBeTruthy();
  });

  it("explains result_too_large in plain words", async () => {
    window.history.replaceState(null, "", "/today");
    api = installFakeApi({
      "GET /api/session": { body: { signedIn: true, expiresAt: Date.now() + 3_600_000, reconnect: false, mode: "live" } },
      "GET /api/stagera/account_settings": { body: { data: { company_name: "Fake Sound Co", timezone: "America/Chicago" } } },
      "GET /api/stagera/shift_role_slots": { status: 422, body: { error: { code: "result_too_large", message: "Narrow the date range" } } },
    });
    render(<App />);
    expect(await screen.findByText(copy.errors.result_too_large)).toBeTruthy();
  });
});
