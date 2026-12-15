# Stagera starter app

Build a shop app for jobs, gear and quotes with React, TypeScript and a small Node server. Try the sample shop first. You can change the branding, choose the pages your team needs and add a page without setting up a database or signing in.

## Try the sample shop

Use Node.js **24.15.0** from [.nvmrc](.nvmrc). Supported versions are `^22.22.2 || ^24.15.0 || >=26.0.0`. Clone or download this repository. Open a terminal in this folder first (on Windows, right-click the folder in File Explorer and choose Open in Terminal).

```sh
node --version
npm ci
npm run dev:fake
```

If `node --version` fails or shows an older version, install the LTS version from nodejs.org, then open a new terminal.

Open the link from the terminal. Look for **Sample data**. This mode runs on your computer with made-up records and needs no credentials.

1. Open **Jobs** and choose a job to see its schedule, client, crew calls and saved quotes. **New job** lets you start with an empty shop.
2. Use **Availability** to check gear for the job's dates. Open **Inventory** to browse gear, review a daily rate or find pull sheets and returns.
3. Choose **Open quote** for a job. Add lines and review the totals. Confirm to save a draft. Saving never sends a quote, reserves gear or creates an invoice.

Fake saves live in memory. Stop with Ctrl+C and run `npm run dev:fake` again to reset the sample shop.

## Make it yours

- Set the brand, accent, time zone and order of work areas in [src/starter.ts](src/starter.ts). Keep one, two or all three areas. The first permitted one opens at `/`.
- [Add a page in five steps](docs/customize.md#add-a-page-in-five-steps) using the run sheet example. Register pages and job sections in [src/extensions.tsx](src/extensions.tsx). Remove the Venue contact or Job notes entry to disable it.
- See the [API map](docs/ai-context.md) for reads, permissions and action names. [PROMPT.md](PROMPT.md) is an optional setup prompt for a coding assistant.

## Connect your own shop locally

Stop `npm run dev:fake` with Ctrl+C before you run `npm run dev`; both use port 8719, and the second one will not start.

With hosted environment variables unset, run `npm run dev` yourself in a terminal. Open the private link, choose **Connect Stagera**, sign in as an admin and approve only the permissions you need. Select **Operations and scheduling** if you want to assign crew.

Local mode binds to loopback. The server keeps tokens in your user profile outside the repo. Protect the computer because a program running as you can access the session. The private link works for this run and may remain in browser history. Never paste it into chat. Sign out and close the terminal when finished. Revoke access in Stagera under **Settings > AI Connections > Connected apps**.

### Enable a local change

The shipped [stagera.actions.json](stagera.actions.json) contains only `["crew.assign"]`. With the shop owner's approval, add just the actions needed to that JSON array and reload the app. For example, `["crew.assign", "quote.create"]` also enables saving draft quotes. Each change requires the matching Stagera permission.

| Action | Stagera permission | Purpose |
| --- | --- | --- |
| `crew.assign` | `crew:write` | Fill an open crew spot |
| `event.create` | `events:write` | Create a job |
| `equipment.update` | `equipment:write` | Change a daily rate |
| `quote.create` | `financial_documents:write` | Save a draft quote |

Fake mode simulates all four separately. Each change goes through a preview and explicit confirmation. Review the target, amounts and warnings before confirming. If the result is uncertain, check Stagera before trying again. This starter has no invoice actions or automatic sending or reserving.

## Host a read-only app for staff

Use **one long-lived Node process** behind HTTPS. Sessions and pending sign-ins live in memory. A restart signs users out. Multiple replicas and serverless functions require a shared session implementation. The current store supports up to 10,000 sessions, with a 12-hour idle timeout and a 7-day maximum lifetime.

1. As an admin, open **Settings > Developer > Your apps** in Stagera and create an app. Register the exact callback URL and select the capability groups your pages require.
2. Set the following environment variables on the host. Keep the session secret in the host's secret store.

| Variable | Value |
| --- | --- |
| `STAGERA_MODE` | `hosted` |
| `STAGERA_CLIENT_ID` | The registered app's client ID. Setting it also selects hosted mode. |
| `STAGERA_REDIRECT_URI` | `https://your-host.example/oauth/callback`. Loopback development can use `http://localhost:8080/oauth/callback`. |
| `STAGERA_SESSION_SECRET` | A randomly generated secret with at least 32 bytes |
| `PORT` | The port your host assigns, for example `8080` |

3. On the host, run `npm ci`, `npm run build` and `npm start`. Open the app's origin and choose **Sign in with Stagera**.

Hosted mode blocks all actions. Each person signs in separately. The app uses `GET /me` for identity, scopes, role, capability groups and price access. Stagera checks each request.

| Access | Example |
| --- | --- |
| Basic crew without read scopes | Sign-in status and user ID only |
| Lead with `events:read` and `equipment:read` | Job list and gear availability, even without prices |
| Price access plus the relevant read scopes | Job detail, saved quotes, gear and pull sheets as permitted |
| Admin with `admin_data` | Shop settings and crew calls |

When a section is unavailable, other permitted sections can still load. Configure a shop time zone in `src/starter.ts` if staff cannot read settings. See [role examples](tests/ui/workspace.test.tsx).

## Troubleshooting and contributing

- If you close the tab, open the link from the terminal again; the plain address http://127.0.0.1:8719 on its own only asks you for that link.
- npm may warn about esbuild and allow-scripts. Check your package policy before allowing install scripts.
- Before your first commit, set `git config user.name "Your Name"` and `git config user.email "you@example.com"` in your clone.
- See [CONTRIBUTING.md](CONTRIBUTING.md) for checks and [SECURITY.md](SECURITY.md) for private reports.

Released under the [MIT License](LICENSE).
