// Built-in pages. Put shop-specific pages in extensions.tsx.
import type { ReactElement } from "react";
import { copy } from "./copy";
import { extraPages } from "./extensions";
import { InventoryPage } from "./features/InventoryPage";
import { QuotesPage } from "./features/QuotesPage";
import { canView } from "./lib/access";
import { match } from "./lib/router";
import type { ShopInfo } from "./lib/shop";
import { ClientsPage } from "./pages/ClientsPage";
import { GearOutPage } from "./pages/GearOutPage";
import { JobPage } from "./pages/JobPage";
import { JobsPage } from "./pages/JobsPage";
import { PullSheetPage, PullSheetsPage } from "./pages/PullSheetsPage";
import { TodayPage } from "./pages/TodayPage";
import { starter, type Area } from "./starter";

export type Route = {
  path: `/${string}`;
  area: Area;
  /** A title adds this route to its area's navigation. Omit for detail routes. */
  nav?: string;
  visible: (shop: ShopInfo) => boolean;
  render: (params: Record<string, string>, search: URLSearchParams) => ReactElement;
};

const builtins: Route[] = [
  { area: "jobs", path: "/jobs", nav: copy.jobs.title, visible: (s) => canView(s, "jobs"), render: () => <JobsPage /> },
  { area: "jobs", path: "/jobs/:id", visible: (s) => canView(s, "job"), render: ({ id }) => <JobPage key={id} id={id ?? ""} /> },
  { area: "inventory", path: "/inventory", nav: copy.topBar.inventory, visible: (s) => canView(s, "inventory"), render: () => <InventoryPage /> },
  { area: "inventory", path: "/gear", nav: copy.topBar.gearOut, visible: (s) => canView(s, "gear"), render: () => <GearOutPage /> },
  { area: "inventory", path: "/pull-sheets", nav: copy.pull.title, visible: (s) => canView(s, "pullSheets"),
    render: (_, query) => <PullSheetsPage eventId={query.get("event_id") || undefined} /> },
  { area: "inventory", path: "/pull-sheets/:id", visible: (s) => canView(s, "pullSheets"),
    render: ({ id }) => <PullSheetPage id={id ?? ""} /> },
  { area: "quotes", path: "/quotes", nav: copy.topBar.quotes, visible: (s) => canView(s, "quotes"), render: () => <QuotesPage /> },
];

export const routes: Route[] = [
  ...builtins,
  { area: "jobs", path: "/today", nav: copy.topBar.today, visible: (s) => canView(s, "today"), render: () => <TodayPage /> },
  { area: "jobs", path: "/clients", nav: copy.clients.title, visible: (s) => canView(s, "clients"), render: () => <ClientsPage /> },
  ...extraPages,
];

export function navigation(shop: ShopInfo, path: string) {
  const allowed = routes.filter((route) => starter.areas.includes(route.area) && route.visible(shop));
  const links = allowed.filter((route) => route.nav);
  const tabs = starter.areas.flatMap((area) => links.filter((route) => route.area === area).slice(0, 1));
  const current = path === "/" ? tabs[0] : routes.find((route) => match(route.path, path));
  const visible = current && allowed.includes(current) ? current : null;
  const related = links.filter((route) => route.area === visible?.area);
  return { tabs, related, current, visible };
}
