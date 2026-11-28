<!-- DRAFT COPY (Cruz) -->
# Stagera starter app

Your shop's own app on Stagera. Stagera keeps your data and its rules; this app is where you (or Claude Code) build the pages and tools your shop wants on top of it. It runs only on this computer.

It comes with three pages that work with your real Stagera data:

- **Today**: jobs with crew calls today and tomorrow, the first call time and who is booked.
- **Job**: one job's schedule, crew and gear. You can book a crew member into an open spot; the app shows Stagera's summary of the change and nothing happens until you click yes.
- **Gear out**: everything checked out right now and when it is due back.

## Start in five minutes

You need Node 22.12 or newer, and a Stagera admin login. If `node --version` fails or shows an older version, install the LTS version from nodejs.org, then open a new terminal.

Open a terminal in this folder first (on Windows, right-click the folder in File Explorer and choose Open in Terminal).

```bash
npm install
npm run dev
```

`npm install` may warn that esbuild has install scripts not covered by allow-scripts. That is expected; the app works without them.

Run `npm run dev` yourself, in a terminal window (it will not start from a script). It prints a one-time link and opens it in your browser. The link keeps out other websites, pages on other local ports and other user accounts on this computer; a program running as you can still use it, as it can anything else you can. The link works for the whole run and stays in your browser history, so close the terminal when you are done; the next run makes a new link. If you close the tab, open the link from the terminal again; the plain address http://127.0.0.1:8719 on its own only asks you for that link. Then click **Connect Stagera**, sign in with your Stagera admin login and approve the connection.

On that page, **Operations and scheduling** is the box that lets this app make changes: jobs, crew bookings, gear and contacts. Leave it unticked for an app that only reads. The app still makes only the changes listed in `stagera.actions.json` (at first, only booking crew), and each one shows you a summary and waits for your click.

To see the app before connecting, run `npm run dev:fake`: the same pages with made-up data. Stop `npm run dev:fake` with Ctrl+C before you run `npm run dev`; both use port 8719, and the second one will not start.

To build with Claude Code, paste [PROMPT.md](PROMPT.md) into a Claude Code session in this folder. Before your first commit, git needs your name and email: `git config user.name "Your Name"` and `git config user.email "you@example.com"`.

## How sign-in works

- The app runs a small server on your computer (127.0.0.1 only). Your browser talks to that server; the server talks to Stagera.
- Sign-in is Stagera's own sign-in page (OAuth with PKCE). No API key is needed and nothing is pasted into a file.
- The sign-in is kept outside this folder, readable only by your user, in your user's settings folder: `%LOCALAPPDATA%\stagera-starter\` on Windows, `~/Library/Application Support/stagera-starter/` on a Mac, `~/.config/stagera-starter/` on Linux. It never reaches the browser and is never committed. **Sign out** deletes it.
- To remove the app's access completely, open Stagera, Settings, AI Connections, Connected apps, and revoke "Local app".

## What works today, and what does not

Works:

- Running on your own computer, signed in as a Stagera admin.
- Reading anything in [docs/ai-context.md](docs/ai-context.md), and making the changes listed in `stagera.actions.json`, each one shown and confirmed first.

Not yet:

- Hosting the app for your whole team on your own web address. It only works on the computer running it, and only for an admin.
- Logins for crew or other staff.
- Plain API writes (they need an API key). Changes go through actions instead.

## Optional: a read-only version on a server (needs the API add-on)

If you want a page your team can open from anywhere, and it only needs to show data, it can run on a server with a Stagera API key instead of a sign-in. This needs Stagera's API add-on, and it is not built into this starter yet. The shape of it:

- Create an API key in Stagera (Settings, AI Connections and API Keys) with read scopes only.
- Keep the key on the server, in an environment variable. Never in the browser code and never in the repo.
- The server forwards only reads (GET) to Stagera with the key. Actions do not work with a key, so there are no changes from this version, and everyone who can open it sees the same data.
- Put the server behind your own login.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the app at http://127.0.0.1:8719 and opens its one-time link |
| `npm run dev:fake` | The same, with made-up data and no sign-in |
| `npm start` | Runs the built app (after `npm run build`) |
| `npm run check` | Typecheck, lint, dependency check, tests and build |
| `npm run gen:api -- --fetch` | Gets Stagera's latest API spec and rebuilds the types |
| `npm run gen:context` | Rebuilds `docs/ai-context.md` and `llms.txt` from the spec |

To use a different port, set `STAGERA_STARTER_PORT` (for example `STAGERA_STARTER_PORT=8720 npm run dev`). The app registers itself with Stagera again for the new port the next time you connect.
