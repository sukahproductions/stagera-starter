// npm run dev       -> local server plus Vite on one port (http://127.0.0.1:8719)
// npm run dev:fake  -> the same, against made-up data (no Stagera account)
// npm start         -> local server plus the built pages from dist/
//
// The one-time link is for the person at the keyboard. With real data it is
// printed only to a real terminal; run from a pipe (a script, a coding
// assistant) the server refuses to start. `dev` also opens the link in the
// default browser through an owner-only file (server/open-link.ts).
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePort, productionConfig, hostedConfig } from "./config";
import { startFakeMode } from "./fake-mode";
import { log, printLoginLink, say } from "./log";
import { defaultSpawn, loginLinkPolicy, openOwnerLink } from "./open-link";
import { PortInUseError, startStarterServer, type RunningStarter } from "./start";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const dev = process.argv.includes("--dev");
const fake = process.argv.includes("--fake");
const openBrowser = dev && !process.argv.includes("--no-open");

const isHosted = process.env.STAGERA_MODE === "hosted" || !!process.env.STAGERA_CLIENT_ID;
if (!isHosted && loginLinkPolicy({ fake, stdoutIsTTY: process.stdout.isTTY === true }) === "refuse") {
  say(
    [
      "",
      "  This needs a real terminal: it prints a one-time link for the person at the keyboard.",
      "  Run `npm run dev` yourself in a terminal window. To try pages without signing in, use `npm run dev:fake`.",
      "",
    ].join("\n"),
  );
  process.exit(2);
}

let app: RunningStarter;
let stopFake: (() => Promise<void>) | null = null;
try {
  if (isHosted) {
    app = await startStarterServer(hostedConfig(root, process.env), { pages: dev ? "dev" : "static" });
    say(`\n  Hosted mode: running on port ${app.port}.\n`);
  } else if (fake) {
    // Made-up data never resolves the real state folder: fake mode keeps its
    // own temporary one, so nothing it does can touch a real sign-in.
    const running = await startFakeMode({ port: parsePort(process.env.STAGERA_STARTER_PORT), pages: dev ? "dev" : "static" });
    app = running.app;
    stopFake = running.close;
    say("\n  Made-up data: this run talks to a fake Stagera on this computer, not your account.");
  } else {
    app = await startStarterServer(productionConfig(root, process.env), { pages: dev ? "dev" : "static" });
  }
} catch (err) {
  // A busy port gets one plain sentence, not a stack trace.
  if (!(err instanceof PortInUseError)) throw err;
  say(`\n  ${err.message}\n`);
  process.exit(1);
}
log("ready", { url: app.url, mode: fake ? "fake" : dev ? "dev" : "start" });
if (!isHosted) printLoginLink(app.loginUrl);
if (!isHosted && openBrowser) {
  openOwnerLink(app, {
    platform: process.platform,
    spawn: defaultSpawn,
    onError: () => say("  (Could not open a browser. Copy the link above.)"),
  });
}

const stop = () => {
  void (stopFake ? stopFake() : app.close()).then(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
