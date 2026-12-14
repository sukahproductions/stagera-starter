import type { AccountSettings } from "../api/shapes";
import { starter } from "../starter";
import { hasAdminData } from "./access";
import { checked, SIGNED_OUT_EVENT, StageraError, stageraGet, stageraGetAs, starterFetch } from "./api";
import type { ShopInfo } from "./shop";

export type Session = {
  signedIn: boolean;
  mode: "live" | "hosted" | "fake";
  enabledActions: string[];
};

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export async function readSession(): Promise<Session> {
  const reply = await checked(await starterFetch("/api/session")) as Partial<Session> | null;
  if (typeof reply?.signedIn !== "boolean" || !reply.mode || !["live", "fake", "hosted"].includes(reply.mode)) {
    throw new StageraError(502, "session_unavailable", "session_unavailable");
  }
  return {
    signedIn: reply.signedIn,
    mode: reply.mode,
    enabledActions: reply.mode !== "hosted" && strings(reply.enabledActions) ? reply.enabledActions : [],
  };
}

export async function loadShop(session: Session): Promise<ShopInfo> {
  const me = session.mode === "hosted" ? (await stageraGet("/me"))?.data : null;
  if (session.mode === "hosted" && (!me || !me.user_id || typeof me.role !== "string" ||
      typeof me.tier !== "number" || !strings(me.scopes) || !strings(me.capability_groups) ||
      typeof me.sees_prices !== "boolean")) {
    throw new StageraError(502, "session_unavailable", "session_unavailable");
  }
  const shop: ShopInfo = {
    mode: session.mode,
    enabledActions: session.enabledActions,
    me,
    now: () => new Date(),
    name: starter.shopName ?? "",
    timezone: starter.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    browserTimezone: !starter.timezone,
  };

  if (hasAdminData(shop)) {
    // Missing settings permission must not block other independent reads.
    try {
      const { data } = await stageraGetAs<AccountSettings>("/account_settings");
      shop.name = starter.shopName || data.company_name || "";
      if (data.timezone && !starter.timezone) {
        shop.timezone = data.timezone;
        shop.browserTimezone = false;
      }
    } catch (err) {
      if (err instanceof StageraError && (err.status === 401 || err.code === "session_changed")) throw err;
    }
  }
  return shop;
}

export const SIGNOUT_REQUEST = "stagera:request-signout";

export function requestSignOut() {
  window.dispatchEvent(new Event(SIGNOUT_REQUEST));
}

/** Tell other tabs only after the server confirms sign-out. */
export async function endSession() {
  const reply = await checked(await starterFetch("/api/signout", { method: "POST" })) as { signedIn?: boolean } | null;
  if (reply?.signedIn !== false) throw new StageraError(502, "signout_failed", "signout_failed");
  window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  if (typeof window.BroadcastChannel === "function") {
    const channel = new window.BroadcastChannel(SIGNED_OUT_EVENT);
    channel.postMessage("signed-out");
    channel.close();
  }
}
