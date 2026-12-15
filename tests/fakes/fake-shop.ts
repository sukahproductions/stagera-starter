// API reads for an isolated demo shop. Each response mirrors the fields used
// by the pages so actions and subsequent reads share the same records.
import { FAKE_SHOP_ZONE as zone, type FakeShop } from "./shop-data";

export { FAKE_CREW, FAKE_EVENT_TODAY, FAKE_EVENT_TOMORROW, FAKE_OPEN_SLOT, FAKE_SHOP_ZONE, todayInZone } from "./shop-data";

function page(rows: unknown[], query: URLSearchParams) {
  const limit = Math.min(100, Math.max(1, Number(query.get("limit")) || 100));
  const start = Math.max(0, Number(query.get("cursor")) || 0);
  const end = start + limit;
  const more = end < rows.length;
  return { data: rows.slice(start, end), pagination: { next_cursor: more ? String(end) : null, has_more: more } };
}

function availability(shop: FakeShop, query: URLSearchParams) {
  const start = query.get("start") ?? shop.today;
  const end = query.get("end") ?? start;
  const ids = query.getAll("equipment_id").flatMap((item) => item.split(","));
  const items = shop.equipment.filter((item) => !ids.length || ids.includes(item.id));
  const data = items.map(({ id, name, stock_quantity }) => {
    // The demo bookings occupy separate date ranges. The busiest day
    // determines how many units are free for the entire requested window.
    const reserved = Math.max(0, ...shop.reservations
      .filter((row) => row.equipment_id === id && row.start_date <= end && row.end_date >= start)
      .map((row) => row.quantity));
    return {
      equipment_id: id, name, stock_quantity, reserved_quantity: reserved,
      held_quantity: 0, available_quantity: stock_quantity - reserved,
    };
  });
  return { data, not_found: ids.filter((id) => !items.some((item) => item.id === id)) };
}

export function fakeShopRead(shop: FakeShop, path: string, query: URLSearchParams): unknown {
  const eventId = query.get("event_id");
  const clientId = query.get("client_id");
  const status = query.get("status");
  const search = query.get("search")?.trim().toLowerCase() ?? "";
  const byJob = (row: { event_id: string }) => !eventId || row.event_id === eventId;
  switch (path) {
    case "/account_settings":
      return { data: { company_name: "Made-up Sound Co", timezone: zone } };
    case "/me":
      return { data: {
        user: { id: "00000000-0000-4000-8000-000000000100", name: "Morgan Example" },
        role: "admin", tier: 1, capability_groups: ["events", "crew", "inventory"], scopes: [], sees_prices: true,
      } };
    case "/events":
      return page(shop.events.filter((row) => !status || row.status === status), query);
    case "/clients":
      return page(shop.clients.filter((row) => row.name.toLowerCase().includes(search)), query);
    case "/client_contacts":
      return page(shop.contacts.filter((row) => !clientId || row.client_id === clientId), query);
    case "/crew_members":
      return page(shop.crew, query);
    case "/shift_role_slots": {
      const shared = { timezone: zone, day_shifts: [], roles: [], truncated: false };
      if (eventId) {
        const event = shop.events.find((row) => row.id === eventId);
        return event ? { ...shared, data: shop.slots.filter(byJob), event } : null;
      }
      const start_date = query.get("start_date") ?? shop.today;
      const end_date = query.get("end_date") ?? shop.tomorrow;
      const data = shop.slots.filter((slot) => slot.shift_date >= start_date && slot.shift_date <= end_date);
      const ids = new Set(data.map((row) => row.event_id));
      return { ...shared, data, events: shop.events.filter((row) => ids.has(row.id)), window: { start_date, end_date } };
    }
    case "/equipment":
      return page(shop.equipment.filter((item) => item.name.toLowerCase().includes(search)), query);
    case "/equipment_categories":
      return page(shop.categories, query);
    case "/equipment_availability":
      return availability(shop, query);
    case "/equipment_reservations":
      return page(shop.reservations.filter((row) => byJob(row) && (!status || row.reservation_status === status)), query);
    case "/pick_lists":
      return page(shop.pickLists.filter(byJob), query);
    case "/quotes":
      return page(shop.quotes.filter((row) => byJob(row) && (!status || row.status === status)), query);
  }
  const parts = path.split("/");
  if (parts.length !== 3) return null;
  const [, kind, id] = parts;
  const rows = kind === "events" ? shop.events
    : kind === "pick_lists" ? shop.pickLists
    : kind === "quotes" ? shop.quotes
    : kind === "equipment" ? shop.equipment
    : kind === "clients" ? shop.clients
    : [];
  const detail = rows.find((row) => row.id === id);
  return detail ? { data: detail } : null;
}
