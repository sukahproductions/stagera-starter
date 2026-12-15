# Working on a shop's Stagera app

Read [the API map](docs/ai-context.md) before choosing an endpoint and [the customization guide](docs/customize.md) before adding a page. Stagera stores the shop's jobs, gear, clients, crew and quotes. The starter supplies a React UI and a Node server that handles sign-in and forwards authorized requests.

## Start safely

Use Node 24.15.0 from `.nvmrc`. Supported versions are `^22.22.2 || ^24.15.0 || >=26.0.0`. Install with `npm ci`.

- **Fake**. `npm run dev:fake` runs the sample shop locally with in-memory saves. Restart to reset. Build and verify here. No Stagera account or MCP connection is required.
- **Local**. The shop owner runs `npm run dev` in their own terminal to connect as an admin. The API session mode is `live`. The server keeps the sign-in outside the repository.
- **Hosted**. A single Node process serves the built app for staff. Each person signs in separately. Hosted mode is read-only and the server blocks actions. See [setup and limits](README.md#host-a-read-only-app-for-staff).

Never run `npm run dev` yourself, never open the one-time link printed at launch and never call the real server's `/api`. That link stays usable for the run. Faking a terminal to get it is forbidden. Never read, print or copy the session folder. Never place a token, key or secret in browser code, source control, logs or chat. Report sign-in errors by code. Do not edit `server/` or the sign-in flow to get past a refusal.

## Shop terms

| What people say | API term |
| --- | --- |
| Job, show, gig | Event, `/events` |
| Crew spot, position | Shift role slot, `/shift_role_slots` |
| Book a crew member | Slot candidate, `crew.assign` |
| Call time | `call_time`, a timestamp |
| Load in, load out, show | `load_in_*`, `load_out_*`, `event_start_time` on the event |
| Gear, hold | `/equipment`, `/equipment_reservations` |
| Out on a job | Reservation status `checked_out` |
| Pull sheet | `/pick_lists` |
| Case, kit, truck | `/kits` and `/vehicles` |
| Client, quote | `/clients` and `/quotes` |

Use `useShop()` and `src/lib/dates.ts` to format timestamps in the shop's time zone. Keep event wall-clock times and calendar dates unchanged.

## Add a page in five steps

1. Check the documented endpoint, filters and access. `src/api/schema.d.ts` is generated from `spec/openapi.json`. `src/api/shapes.ts` fills gaps and describes the hosted-only `GET /me`. Never invent fields or filters.
2. Add a failing test with `installFakeApi`. See `tests/ui/workspace.test.tsx` for role fixtures. `tests/fakes/` also supplies the sample shop.
3. Create a React page in `src/pages/`. Prefer `stageraGet`, `useRead` and `PagedList`. Use `stageraGetAs<T>` for documented hand-written shapes. Give independent sections their own loading, error and empty states. Show a permission message for 403. Never silently drop later pages.
4. Register a typed route in `src/extensions.tsx`. See [the run sheet example](docs/customize.md#add-a-page-in-five-steps). Set branding and enabled areas in `src/starter.ts`. Built-ins live in `src/routes.tsx`, `src/pages/` and `src/features/`. Shared labels live in `src/copy.ts`.
5. Verify in `npm run dev:fake`, then run `npm run check`. Confirm an unauthorized role neither sees the link nor triggers the read.

Use `canView` and `hasScope` from `src/lib/access.ts`. Hosted identity includes `user_id`, `role`, `tier`, `capability_groups`, `scopes` and `sees_prices`. There is no display name. Basic crew may have only identity access. Check admin data permissions before requesting settings or crew calls. Avoid expanded reads in hosted mode. Navigation visibility cannot grant API permissions.

## Changes require review and confirmation

- The local default in `stagera.actions.json` is `crew.assign` only. Ask the shop owner before enabling each additional action. `event.create`, `equipment.update` and `quote.create` are opt-in. Fake mode simulates all four. No automatic sending, reserving gear or invoice actions.
- Check `useShop().enabledActions`. Follow `src/components/AssignCrew.tsx`. Call `prepare`, show the summary and warnings with `ConfirmAction`, then let the person decide. Only the code in `src/lib/actions.tsx` checks that the change was shown and confirmed. Never call the execute route directly.
- The server restricts execution to a prepared, enabled change, once, within five minutes or the earlier upstream expiry. If the outcome is uncertain, check Stagera before another attempt. Never retry an uncertain write automatically.
- Never use a separate MCP connection for writes. Confirm with the owner before adding behavior involving external recipients, tax, pay, invoices or payments.
- Local sign-in lives in `server/auth.ts`. `server/modes/hosted.ts` holds hosted tokens and pending sign-ins in memory, with signed opaque references in cookies. See `server/app.ts` for request checks and permissions.

## Maintenance

- `npm run check` runs type checking, lint, dependency resolution, tests and build. The host runs `npm run build` then `npm start` with hosted configuration.
- `npm run gen:api` regenerates types from the pinned spec. `npm run gen:context` regenerates the API map and `llms.txt`. Only refresh a pinned spec deliberately.
- Before adding or updating a dependency, ask the owner and explain why. Pin an exact version published at least seven days ago. Check `npm view <package> time --json` and install with `npm install --before=<date>` using a date at least seven days back. Run `npm run check:deps` and `npm run check:ages`.
- Avoid em dashes in code, comments and text.
