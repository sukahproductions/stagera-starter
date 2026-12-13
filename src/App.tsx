// The app shell: checks the sign-in with the local server, loads the shop's
// name and time zone, then shows the page for the current address.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { AccountSettings, Me } from "./api/shapes";
import { SignIn } from "./components/SignIn";
import { copy } from "./copy";
import { ErrorState } from "./components/States";
import { TopBar } from "./components/TopBar";
import { checked, SIGNED_OUT_EVENT, StageraError, stageraGetAs, starterFetch } from "./lib/api";
import { match, navigate, usePath } from "./lib/router";
import { ShopProvider, type ShopInfo } from "./lib/shop";
import { routes } from "./routes";

type Session = "checking" | "signed_out" | "signed_in";

function browserZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function App() {
  const [session, setSession] = useState<Session>("checking");
  const [sessionError, setSessionError] = useState<StageraError | null>(null);
  const [shop, setShop] = useState<{ name: string; timezone: string } | null>(null);
  const [me, setMe] = useState<Me["data"] | null>(null);
  const [fake, setFake] = useState(false);
  const [mode, setMode] = useState("live");
  const path = usePath();
  const signInError = useMemo(() => new URLSearchParams(window.location.search).get("signin_error"), []);

  const checkSession = useCallback(() => {
    starterFetch("/api/session")
      .then(checked)
      .then(
        (body) => {
          const reply = body as { signedIn?: boolean; mode?: string };
          setFake(reply.mode === "fake");
          if (reply.mode) setMode(reply.mode);
          setSession(reply.signedIn === true ? "signed_in" : "signed_out");
        },
        (err: unknown) => setSessionError(err instanceof StageraError ? err : new StageraError(0, "network", "network")),
      );
  }, []);

  useEffect(() => {
    checkSession();
    const onSignedOut = () => setSession("signed_out");
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
  }, [checkSession]);

  useEffect(() => {
    if (session !== "signed_in") return;
    let live = true;
    stageraGetAs<AccountSettings>("/account_settings").then(
      (settings) => {
        if (live) setShop({ name: settings.data.company_name ?? "", timezone: settings.data.timezone || browserZone() });
      },
      () => {
        if (live) setShop({ name: "", timezone: browserZone() });
      },
    );
    stageraGetAs<Me>("/me" as never).then((res) => { if (live) setMe(res.data); }).catch(() => {});
    return () => {
      live = false;
    };
  }, [session]);

  const shopInfo = useMemo<ShopInfo | null>(
    () => (shop ? { name: shop.name, timezone: shop.timezone, now: () => new Date(), mode } : null),
    [shop, mode],
  );

  const signOut = () => {
    void starterFetch("/api/signout", { method: "POST" }).finally(() => {
      setShop(null);
      setMe(null);
      setSession("signed_out");
      navigate("/");
    });
  };

  if (sessionError) {
    const retry = () => {
      setSessionError(null);
      checkSession();
    };
    return <ErrorState error={sessionError} onRetry={retry} />;
  }
  if (session === "checking") return null;
  if (session === "signed_out") return <SignIn error={signInError} />;

  let page = null;
  for (const route of routes) {
    const params = match(route.path, path);
    if (params) {
      page = route.render(params);
      break;
    }
  }

  return (
    <div className="min-h-screen bg-white text-neutral-900">
      {fake && (
        <p role="note" className="border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-sm text-amber-900">
          {copy.fakeBanner}
        </p>
      )}
      <TopBar shopName={shop?.name ?? ""} personName={me?.user?.name} role={me?.role} path={path} onSignOut={signOut} />
      <main className="mx-auto max-w-3xl">
        {shopInfo ? <ShopProvider value={shopInfo}>{page ?? <ErrorState error={new StageraError(404, "not_found", "not_found")} />}</ShopProvider> : null}
      </main>
    </div>
  );
}
