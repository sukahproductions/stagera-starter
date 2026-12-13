// The bar across the top: the shop's name from Stagera, the pages, sign out.
import { copy } from "../copy";
import { Link } from "../lib/router";
import { routes } from "../routes";

export function TopBar({ shopName, personName, role, path, onSignOut }: { shopName: string; personName?: string; role?: string; path: string; onSignOut: () => void }) {
  return (
    <header className="flex items-center gap-4 border-b border-neutral-200 bg-white px-4 py-2">
      <span className="font-semibold text-neutral-900">{shopName || copy.topBar.loadingName}</span>
      {personName && <span className="text-sm text-neutral-500">{personName} ({role})</span>}
      <nav className="flex gap-3 text-sm">
        {routes
          .filter((route) => route.nav)
          .map((route) => (
            <Link
              key={route.path}
              to={route.path}
              className={path === route.path ? "font-medium text-[var(--accent)]" : "text-neutral-600 hover:text-neutral-900"}
            >
              {route.nav ?? ""}
            </Link>
          ))}
      </nav>
      <button type="button" onClick={onSignOut} className="ml-auto text-sm text-neutral-600 hover:text-neutral-900">
        {copy.topBar.signOut}
      </button>
    </header>
  );
}
