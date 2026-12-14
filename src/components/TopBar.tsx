import { copy } from "../copy";
import { Link } from "../lib/router";
import { useShop } from "../lib/shop";
import { requestSignOut } from "../lib/session";
import type { navigation, Route } from "../routes";
import { starter, type Area } from "../starter";

const paths: Record<Area, string> = {
  jobs: "M3 6h18v14H3zM8 6V3h8v3M3 11h18M10 11v2h4v-2",
  inventory: "M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10M7 5l9 5",
  quotes: "M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4",
};

export function TopBar({ tabs, related, visible }: ReturnType<typeof navigation>) {
  const shop = useShop();
  const active = (route: Route) => visible === route || (!visible?.nav && visible?.path.startsWith(route.path + "/"));
  return (
    <header className="starter-header">
      <div className="starter-width starter-bar">
        <div className="starter-brand">
          <svg viewBox="0 0 28 28" aria-hidden="true">
            <path d="M2 8 14 2l12 6-12 6zM2 14l4-2 8 4 8-4 4 2-12 6zM2 20l4-2 8 4 8-4 4 2-12 6z" />
          </svg>
          {starter.brand}
        </div>
        {shop.name && <span className="starter-shop" title={shop.name}>{shop.name}</span>}
        {tabs.length > 0 && (
          <nav className="starter-nav" aria-label={copy.topBar.areas}>
            {tabs.map((route) => (
              <Link key={route.path} current={visible?.area === route.area} to={route.path}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[route.area]} /></svg>
                {route.nav}
              </Link>
            ))}
          </nav>
        )}
        <div className="starter-account">
          {shop.mode === "fake" && <span role="note" className="starter-sample">{copy.fakeBanner}</span>}
          {shop.me && <span className="starter-role">{shop.me.role.replaceAll("_", " ")} · {copy.readOnly}</span>}
          <button type="button" onClick={requestSignOut}>{copy.topBar.signOut}</button>
        </div>
      </div>
      {related.length > 1 && (
        <nav className="starter-width starter-subnav" aria-label={copy.topBar.tools}>
          {related.map((route) => (
            <Link key={route.path} to={route.path} current={active(route)}>
              {route.path === "/jobs" ? copy.topBar.allJobs : route.path === "/inventory" ? copy.jobs.availability : route.nav}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
