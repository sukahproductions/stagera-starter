# This repo: the shop's own app on Stagera

Read this first, then `docs/ai-context.md` before you use any endpoint.

## What Stagera is

Stagera runs the business side of an AV, lighting or event production shop: jobs, quotes, invoices, crew scheduling, gear and trucks. Stagera keeps the data and the rules. This repo is the shop's own app on top of it: pages and tools the shop wants that Stagera does not have yet. 

It can run in two modes:
- **Local mode**: runs only on the owner's computer, signed in to Stagera as an admin. Allows read and write actions.
- **Hosted mode**: deployed to a server for the whole crew. Hosted mode is read-only (actions are blocked). Staff and crew sign in with their own Stagera logins and see only what their role allows.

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

- `server/`: the Node server supporting both local and hosted modes. Sign-in, the read proxy, and the page guard.
- `server/modes/`: `local.ts` and `hosted.ts` providing the `SessionManager` interface. Local keeps tokens on disk outside the repo. Hosted keeps them server-side (in-memory) tied to an encrypted, signed session cookie.
- `stagera.actions.json`: the actions this app may run in local mode.
- `src/lib/api.ts`: `stageraGet` (typed reads), `stageraGetAs` (reads the spec leaves untyped), `readAllPages` (cursor pages).
- `src/lib/actions.tsx`: `describe`, `prepare`, `execute` and `<ConfirmAction>`.
- `src/components/AssignCrew.tsx`: one complete change (pick, prepare, show, confirm).
- `src/pages/`: one file per page. `src/routes.tsx`: the list of pages.
- `src/copy.ts`: every word a page shows.
- `src/api/schema.d.ts`: generated types (`npm run gen:api`). `src/api/shapes.ts`: hand-written types for replies the spec does not describe.
- `spec/openapi.json` and `spec/actions.json`: the pinned Stagera spec and action list.
- `tests/`: Vitest. `tests/fakes/` has a fake Stagera, also used by `npm run dev:fake`.

## Rules

- **Hosted mode is read-only**. Actions like `crew.assign` are blocked by the server and hidden in the UI. 
- In local mode, every change goes prepare, show, confirm, execute. Call `prepare`, render `<ConfirmAction>`, and let the person click yes. The local server runs only a change it prepared itself, once, within five minutes, and only for actions on the allowlist. Only the code in `src/lib/actions.tsx` makes sure a person saw the summary and clicked yes. Never call the execute route any other way.
- Add an action to `stagera.actions.json` only after the owner says yes to that action.
- Never put a token, key or secret in the browser code, in the repo, or in a log. Never read, print or copy the session folder.
- If something fails, stop and tell the owner the error code. Do not edit `server/` or the sign-in code to get past it.
- Read `docs/ai-context.md` before guessing an endpoint. If a read is not there, it does not exist; ask the owner rather than inventing one.
- Use `/me` to show the person's name and role. If a page gets a 403 `insufficient_scope`, show a clear "Your role cannot see this" state instead of an error.
- Do not add a package without a reason; see "Before adding or updating a dependency" below.
- No em dashes in code, comments or text.
- Never run `npm run dev` yourself, never open the one-time link it prints, and never call `/api` on the real server yourself. The owner runs `npm run dev` in their own terminal. Build and test with `npm run dev:fake` and the tests. Faking a terminal to get it is forbidden.

## Before adding or updating a dependency

1. Ask the owner, and say why.
2. Pin an exact version published at least seven days ago (`npm view <package> time --json`).
3. Install with `npm install --before=<a date at least seven days back>` so the packages it pulls in are old enough too.
4. Run `npm run check:deps` and `npm run check:ages`.

## Commands

Node 22.12 or newer.

- `npm run dev`: the real app in local mode at http://127.0.0.1:8719, for the owner to run in their own terminal.
- `npm run dev:fake`: the same app with made-up data and no sign-in, to see a page before connecting.
- `npm run check`: typecheck, lint, dependency check, tests and build.
- `npm run build` and `npm start`: runs the built app (starts in hosted mode if `STAGERA_CLIENT_ID` is present, or local otherwise).
- `npm run gen:api -- --fetch`: pull Stagera's latest spec and regenerate the types. Then `npm run gen:context`.