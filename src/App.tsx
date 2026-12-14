import { useEffect, useState, type CSSProperties } from "react";
import { SignIn } from "./components/SignIn";
import { ErrorState, Loading } from "./components/States";
import { TopBar } from "./components/TopBar";
import { copy } from "./copy";
import { DraftProvider } from "./features/DraftProvider";
import { SESSION_CHANGED_EVENT, SIGNED_OUT_EVENT, StageraError } from "./lib/api";
import { match, navigate, useLocation } from "./lib/router";
import { endSession, loadShop, readSession, requestSignOut, SIGNOUT_REQUEST, type Session } from "./lib/session";
import { ShopProvider, type ShopInfo } from "./lib/shop";
import { useRead } from "./lib/useRead";
import { navigation } from "./routes";
import { starter } from "./starter";

function Workspace({ shop }: { shop: ShopInfo }) {
  const { path, search } = useLocation();
  const nav = navigation(shop, path);
  const route = nav.visible;
  let body;
  if (route) {
    const params = path === "/" ? {} : match(route.path, path) ?? {};
    body = route.render(params, new URLSearchParams(search));
  } else if (nav.tabs.length === 0 && shop.me) {
    body = (
      <section className="starter-surface mt-8 p-6">
        <h1 className="starter-title">{copy.access.signedIn}</h1>
        <p className="mt-3">{copy.access.noPages}</p>
        <p className="mt-2 break-all text-xs">{copy.access.user} · {shop.me.user_id}</p>
      </section>
    );
  } else {
    body = <ErrorState error={nav.current
      ? new StageraError(403, "insufficient_scope", "insufficient_scope")
      : new StageraError(404, "not_found", "not_found")} />;
  }
  return (
    <ShopProvider value={shop}>
      <DraftProvider>
        <TopBar {...nav} />
        <main className="starter-width">{body}</main>
        {shop.mode === "fake" && <footer className="starter-width starter-footer">{copy.fakeNote}</footer>}
      </DraftProvider>
    </ShopProvider>
  );
}

function SignedIn({ session }: { session: Session }) {
  const shop = useRead(() => loadShop(session), []);
  if (shop.status === "loading") return <Loading label={copy.access.checking} />;
  if (shop.status === "error") {
    return (
      <main className="starter-width">
        <ErrorState error={shop.error} onRetry={shop.reload} />
        <button className="starter-button" type="button" onClick={requestSignOut}>{copy.topBar.signOut}</button>
      </main>
    );
  }
  return <Workspace shop={shop.data} />;
}

function SessionGate() {
  const session = useRead(readSession, []);
  const [logout, setLogout] = useState<"idle" | "pending" | "failed" | "done" | "changed">("idle");

  useEffect(() => {
    const signedOut = () => {
      setLogout("done");
      navigate("/");
    };
    const changed = () => {
      // Drop all page and draft state. The replacement session is still valid.
      setLogout("changed");
      window.history.replaceState(null, "", "/");
    };
    const signOut = () => {
      setLogout("pending");
      void endSession().catch(() => setLogout((last) => last === "pending" ? "failed" : last));
    };
    const channel = typeof window.BroadcastChannel === "function" ? new window.BroadcastChannel(SIGNED_OUT_EVENT) : null;
    if (channel) channel.onmessage = signedOut;
    window.addEventListener(SIGNOUT_REQUEST, signOut);
    window.addEventListener(SIGNED_OUT_EVENT, signedOut);
    window.addEventListener(SESSION_CHANGED_EVENT, changed);
    return () => {
      channel?.close();
      window.removeEventListener(SIGNOUT_REQUEST, signOut);
      window.removeEventListener(SIGNED_OUT_EVENT, signedOut);
      window.removeEventListener(SESSION_CHANGED_EVENT, changed);
    };
  }, []);

  if (logout === "changed") {
    return (
      <main className="starter-width">
        <p className="my-5" role="alert">{copy.errors.session_changed}</p>
        <a className="starter-button" href="/">{copy.access.reload}</a>
      </main>
    );
  }
  if (logout === "pending") return <Loading label={copy.access.signingOut} />;
  if (logout === "failed") {
    return (
      <main className="starter-width">
        <p className="my-5" role="alert">{copy.errors.signout_failed}</p>
        <button className="starter-button" type="button" onClick={requestSignOut}>{copy.access.retry}</button>
      </main>
    );
  }
  if (session.status === "loading") return <Loading label={copy.access.checking} />;
  if (session.status === "error") return <ErrorState error={session.error} onRetry={session.reload} />;
  if (logout === "done" || !session.data.signedIn) {
    return <SignIn hosted={session.data.mode === "hosted"} error={new URLSearchParams(window.location.search).get("signin_error")} />;
  }
  return <SignedIn session={session.data} />;
}

export function App() {
  return (
    <div className="starter-app" style={{ "--accent": starter.accent, "--blue": starter.accent } as CSSProperties}>
      <SessionGate />
    </div>
  );
}
