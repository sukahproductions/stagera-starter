// Keep the UI within the signed-in person's access. The API makes the final decision.
import { starter, type Area } from "../starter";
import type { ShopInfo } from "./shop";

export type View = Area | keyof typeof starter.tools | "job";

export function hasAdminData(shop: ShopInfo): boolean {
  return shop.mode !== "hosted" ||
    (shop.me?.role === "admin" && shop.me.capability_groups.includes("admin_data"));
}

export function hasScope(shop: ShopInfo, scope: string): boolean {
  return shop.mode !== "hosted" || shop.me?.scopes.includes(scope) === true;
}

export function canView(shop: ShopInfo, view: View): boolean {
  const prices = shop.mode !== "hosted" || shop.me?.sees_prices === true;
  const jobs = starter.areas.includes("jobs");
  const inventory = starter.areas.includes("inventory");
  switch (view) {
    case "jobs": return jobs && hasScope(shop, "events:read");
    case "job": return jobs && prices && hasScope(shop, "events:read");
    case "today": return jobs && starter.tools.today && hasAdminData(shop);
    case "clients": return jobs && starter.tools.clients && hasScope(shop, "clients:read");
    case "inventory": return inventory && hasScope(shop, "equipment:read");
    case "gear": return inventory && starter.tools.gear && prices && hasScope(shop, "equipment_reservations:read");
    case "pullSheets": return inventory && starter.tools.pullSheets && prices && hasScope(shop, "pick_lists:read");
    case "quotes": return starter.areas.includes("quotes") && prices && hasScope(shop, "quotes:read");
  }
}
