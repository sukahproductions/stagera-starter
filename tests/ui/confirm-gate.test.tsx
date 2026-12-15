// @vitest-environment jsdom
// Sabotage for this group: in src/lib/actions.tsx make execute skip the
// shown and confirmed checks. "will not execute before the summary is shown"
// and "will not execute while the summary is shown but not confirmed" go red.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../../src/copy";
import {
  ConfirmAction,
  ConfirmGateError,
  describe as describeAction,
  execute,
  prepare,
  type Prepared,
} from "../../src/lib/actions";
import { installFakeApi, type FakeBrowserApi } from "../fakes/fake-browser-api";
import { confirmedAssign, CREW_ID, preparedAssign, SLOT_OPEN_ID } from "../fakes/fixtures";

let api: FakeBrowserApi;

beforeEach(() => {
  api = installFakeApi({
    "POST /api/actions/prepare": { status: 201, body: preparedAssign },
    "POST /api/actions/execute": confirmedAssign,
  });
});

afterEach(() => {
  cleanup();
  api.restore();
});

async function prepared(): Promise<Prepared> {
  return prepare("crew.assign", { slot_id: SLOT_OPEN_ID, crew_member_id: CREW_ID });
}

async function expectGate(promise: Promise<unknown>, code: string): Promise<void> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ConfirmGateError);
  expect((error as ConfirmGateError).code).toBe(code);
}

describe("the confirm gate", () => {
  it("rejects missing, blank or mismatched previews before rendering confirmation", async () => {
    for (const body of [
      { ...preparedAssign, preview: null },
      { ...preparedAssign, preview: { summary: " " } },
      { ...preparedAssign, action: "quote.create" },
    ]) {
      api.set("POST /api/actions/prepare", { status: 201, body });
      await expect(prepared()).rejects.toMatchObject({ code: "invalid_preview" });
    }
    expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(0);
  });

  it("prepares through the local server and returns the summary", async () => {
    const p = await prepared();
    expect(p.summary).toBe(preparedAssign.preview.summary);
    const call = api.callsTo("POST", "/api/actions/prepare")[0];
    expect(call?.headers.get("X-Starter")).toBe("1");
    expect(JSON.parse(call?.body ?? "{}")).toEqual({
      action: "crew.assign",
      input: { slot_id: SLOT_OPEN_ID, crew_member_id: CREW_ID },
    });
  });

  it("will not execute before the summary is shown", async () => {
    const p = await prepared();
    await expectGate(execute(p), "not_shown");
    expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(0);
  });

  it("will not execute while the summary is shown but not confirmed", async () => {
    const p = await prepared();
    render(<ConfirmAction prepared={p} onDone={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText(preparedAssign.preview.summary)).toBeTruthy();
    expect(screen.getByText(preparedAssign.preview.warnings[0] ?? "")).toBeTruthy();
    await expectGate(execute(p), "not_confirmed");
    expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(0);
  });

  it("executes once after the explicit click, sending only the prepared id", async () => {
    const p = await prepared();
    const onDone = vi.fn();
    render(<ConfirmAction prepared={p} onDone={onDone} onCancel={vi.fn()} />);
    const button = screen.getByRole("button", { name: copy.confirm.yes });
    await act(async () => {
      fireEvent.click(button);
    });
    await act(async () => {
      fireEvent.click(button);
    });
    const calls = api.callsTo("POST", "/api/actions/execute");
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({ prepared_id: preparedAssign.prepared_id });
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(confirmedAssign);
    await expectGate(execute(p), "already_used");
  });

  it("never executes after cancel", async () => {
    const p = await prepared();
    const onCancel = vi.fn();
    render(<ConfirmAction prepared={p} onDone={vi.fn()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole("button", { name: copy.confirm.no }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    await expectGate(execute(p), "already_used");
    expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(0);
  });

  it("refuses a summary that did not come from prepare", async () => {
    const p = await prepared();
    const forged = { ...p } as Prepared;
    render(<ConfirmAction prepared={forged} onDone={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByRole("button", { name: copy.confirm.yes })).toBeNull();
    await expectGate(execute(forged), "not_prepared");
    expect(api.callsTo("POST", "/api/actions/execute")).toHaveLength(0);
  });

  it("says when an action sends something outside Stagera", () => {
    expect(describeAction("crew.assign")?.sendsOutside).toBe(false);
    expect(describeAction("crew.assign")?.capability).toBe("crew:write");
    expect(describeAction("invoice.send")?.sendsOutside).toBe(true);
    expect(describeAction("not.an.action")).toBeNull();
  });

  it("is the only browser code that calls execute", () => {
    const root = resolve(__dirname, "../../src");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(name)) files.push(full);
      }
    };
    walk(root);
    const callers = files.filter((f) => readFileSync(f, "utf8").includes("/api/actions/execute"));
    expect(callers.map((f) => f.slice(root.length + 1).replaceAll("\\", "/"))).toEqual(["lib/actions.tsx"]);
  });
});

// Sabotage for this group: in src/lib/actions.tsx stop rendering
// preview.target and preview.changes. "shows what will change, as text" goes red.
describe("what the confirm panel shows", () => {
  it("shows what will change, as text", async () => {
    api.set("POST /api/actions/prepare", {
      status: 201,
      body: {
        ...preparedAssign,
        action: "invoice.send",
        preview: {
          summary: "Send invoice INV-9 to the client",
          recipients: [{ email: "recipient@example.test" }],
          amounts: { total_amount: 1200.25 },
          irreversible_effects: ["A copy goes to the recipient."],
          status_transition: { from: "open", to: "pending" },
          target: { invoice_number: "INV-9", balance_due: 1250.5 },
          changes: {
            recipient_email: "pay@example.test",
            cc: ["ap@example.test"],
            note: "<img src=x onerror=alert(1)>",
            status: { before: "draft", after: "sent" },
          },
          warnings: [],
        },
      },
    });
    const p = await prepare("invoice.send", { id: "x" });
    const { container } = render(<ConfirmAction prepared={p} onDone={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText("INV-9")).toBeTruthy();
    expect(screen.getByText("recipient@example.test")).toBeTruthy();
    expect(screen.getByText("1200.25")).toBeTruthy();
    expect(screen.getByText("pending")).toBeTruthy();
    expect(screen.getByText("A copy goes to the recipient.")).toBeTruthy();
    expect(screen.getByText("1250.5")).toBeTruthy();
    expect(screen.getByText("pay@example.test")).toBeTruthy();
    // Long values wrap instead of running off the panel.
    expect(screen.getByText("pay@example.test").closest("dd")?.className).toContain("break-words");
    expect(screen.getByText("ap@example.test")).toBeTruthy();
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("draft")).toBeTruthy();
    expect(screen.getByText("sent")).toBeTruthy();
    expect(screen.getByText(copy.confirm.sendsOutside)).toBeTruthy();
  });
});

// Sabotage for this group: in src/lib/actions.tsx keep the Yes button after an
// outcome_unknown reply. "offers no retry when the outcome is unknown" goes red.
describe("an execute whose outcome is unknown", () => {
  it("offers no retry when the outcome is unknown", async () => {
    api.set("POST /api/actions/execute", {
      status: 504,
      body: { error: { code: "outcome_unknown", message: "This may have gone through. Check Stagera before trying again." } },
    });
    const p = await prepared();
    render(<ConfirmAction prepared={p} onDone={vi.fn()} onCancel={vi.fn()} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: copy.confirm.yes }));
    });
    expect(await screen.findByText(copy.errors.outcome_unknown)).toBeTruthy();
    expect(screen.queryByRole("button", { name: copy.confirm.yes })).toBeNull();
    expect(screen.queryByRole("button", { name: copy.confirm.working })).toBeNull();
    expect(screen.getByRole("button", { name: copy.confirm.close })).toBeTruthy();
  });
});
