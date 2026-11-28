<!-- DRAFT COPY (Cruz) -->
# This repo: the shop's own app on Stagera

Read this first, then `docs/ai-context.md` before you use any endpoint.

## What Stagera is

Stagera runs the business side of an AV, lighting or event production shop: jobs, quotes, invoices, crew scheduling, gear and trucks. Stagera keeps the data and the rules. This repo is the shop's own app on top of it: pages and tools the shop wants that Stagera does not have yet. It runs only on the owner's computer, signed in to Stagera as an admin.

## Words

| The shop says | The API calls it |
| --- | --- |
| Job, show, gig | event (`/events`, also `/jobs`) |
| Crew spot, position | shift role slot (`/shift_role_slots`) |
| Booking someone | a slot candidate; the change is the `crew.assign` action |
| Call time | `call_time` on a slot (a timestamp) |
| Load in, load out, show times | `load_in_*`, `load_out_*`, `event_start_time` on the event (wall-clock times, no zone) |
| Gear | equipment (`/equipment`) |
| Gear on a job, a hold | equipment reservation (`/equipment_reservations`) |
| Checked out, out on a job | reservation status `checked_out` |
| Pull sheet | pick list (`/pick_lists`) |
| Case, kit | kit (`/kits`) |
| Truck | vehicle (`/vehicles`) |
| Client | client (`/clients`) |

Times: show clock times the way people say them (8:00 AM), in the shop's time zone from `GET /account_settings` (`timezone`). `useShop()` gives you the zone and the shop name.

## How this repo is laid out

- `server/`: the local server. Sign-in (OAuth with PKCE on a 127.0.0.1 callback), the one-time link and local cookie, the read proxy, the prepare and execute routes, and the page guard. Pages never import from here. Do not change it to get around an error.
- `stagera.actions.json`: the actions this app may run. Ships with only `crew.assign`.
- `src/lib/api.ts`: `stageraGet` (typed reads), `stageraGetAs` (reads the spec leaves untyped), `readAllPages` (cursor pages).
- `src/lib/actions.tsx`: `describe`, `prepare`, `execute` and `<ConfirmAction>`.
- `src/components/AssignCrew.tsx`: one complete change (pick, prepare, show, confirm). **Copy this file for a new action.**
- `src/lib/useRead.ts`: loading, error and ready for a page.
- `src/components/States.tsx`: the loading, empty and error rows every page uses.
- `src/pages/`: one file per page. `src/routes.tsx`: the list of pages.
- `src/copy.ts`: every word a page shows.
- `src/api/schema.d.ts`: generated types (`npm run gen:api`). `src/api/shapes.ts`: hand-written types for replies the spec does not describe.
- `spec/openapi.json` and `spec/actions.json`: the pinned Stagera spec and action list. `docs/ai-context.md` and `llms.txt` are generated from them (`npm run gen:context`).
- `tests/`: Vitest. `tests/fakes/` has a fake Stagera, also used by `npm run dev:fake`.

The sign-in (tokens) is kept outside this repo, in a per-user folder (Windows `%LOCALAPPDATA%\stagera-starter\`, macOS `~/Library/Application Support/stagera-starter/`, Linux `~/.config/stagera-starter/`). Never read, print or copy the session folder.

## Add a page in five steps

1. Find the reads in `docs/ai-context.md`. Note the path, the query, the fields and the limits.
2. Write a test first in `tests/ui/`, using `installFakeApi` from `tests/fakes/fake-browser-api.ts` with loading, empty, error and ready cases. Start the file with a comment naming one deliberate break in your page that turns the test red, and try it once. Run `npm test` and watch it fail before you write the page.
3. Add `src/pages/YourPage.tsx`: load with `useRead` and `stageraGet`, show `Loading`, `Empty` and `ErrorState` from `src/components/States.tsx`, put the words in `src/copy.ts`.
4. Add one line to `src/routes.tsx` (give it `nav` to show it in the top bar).
5. Run `npm run check`. Look at it with `npm run dev:fake` (made-up data), then in the running app with real data.

Keep the look: plain rows, one accent colour (`--accent` in `src/index.css`), no cards or shadows.

## Rules

- Every change goes prepare, show, confirm, execute. Call `prepare`, render `<ConfirmAction>`, and let the person click yes. The local server runs only a change it prepared itself, once, within five minutes, and only for actions on the allowlist. Only the code in `src/lib/actions.tsx` makes sure a person saw the summary and clicked yes. Never call the execute route any other way.
- Add an action to `stagera.actions.json` only after the owner says yes to that action. An action flagged [sends] in `docs/ai-context.md` (it reaches a client or crew), or one that touches money, pay or tax, needs the owner's explicit yes for that one action, and before shipping it check that the confirm panel shows who receives it or the amounts.
- Never call an action that changes pay, tax or payments without the owner's explicit yes for that action. Never build something that edits those records any other way.
- Never put a token, key or secret in the browser code, in the repo, or in a log. Never read, print or copy the session folder.
- `npm run dev` refuses to start without a real terminal, so by default the link is never printed to an assistant; faking a terminal to get it is forbidden.
- Never run `npm run dev` yourself, never open the one-time link it prints, and never call `/api` on the real server yourself. The owner runs `npm run dev` in their own terminal. Build and test with `npm run dev:fake` and the tests.
- If something fails, stop and tell the owner the error code. Do not edit `server/` or the sign-in code to get past it.
- Read `docs/ai-context.md` before guessing an endpoint. If a read is not there, it does not exist; ask the owner rather than inventing one.
- The plain REST writes (PATCH, POST and DELETE on records) need an API key and refuse this app's sign-in. Use actions.
- A 403 `mcp_action_permission_required` means the admin did not turn that permission on when connecting. A 403 `action_not_enabled` means the action is not in `stagera.actions.json`. Tell the owner; do not work around either.
- Do not add a package without a reason; see "Before adding or updating a dependency" below.
- No em dashes in code, comments or text.

## Before adding or updating a dependency

1. Ask the owner, and say why.
2. Pin an exact version published at least seven days ago (`npm view <package> time --json`).
3. Install with `npm install --before=<a date at least seven days back>` so the packages it pulls in are old enough too.
4. Run `npm run check:deps` (every import resolves from this repo) and `npm run check:ages` (no package in the lockfile is newer than seven days before the lockfile was committed; it needs the network, so it is not part of `npm run check`).

## Commands

Node 22.12 or newer.

- `npm run dev`: the real app at http://127.0.0.1:8719, for the owner to run in their own terminal. It prints a one-time link and opens it in the browser.
- `npm run dev:fake`: the same app with made-up data and no sign-in, to see a page before connecting.
- `npm run check`: typecheck, lint, dependency check, tests and build.
- `npm run gen:api -- --fetch`: pull Stagera's latest spec and regenerate the types. Then `npm run gen:context`.
