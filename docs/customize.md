# Make the starter your own

Start with `npm ci` and `npm run dev:fake`. Use the printed link. Open a job and try filtering the list, opening a quote or inspecting its pull sheets. Stop the process with Ctrl+C and restart it to restore the sample shop.

## Set the brand and choose work areas

The tab title and inline SVG icon live in [index.html](../index.html). Change the matching logo in [TopBar](../src/components/TopBar.tsx) if you use your own mark.

Edit the exported `starter` object in [src/starter.ts](../src/starter.ts). Set `brand` for the label beside the logo and choose an `accent` color that stays legible on white. Set `shopName` and an IANA `timezone` such as `America/Chicago` to override the defaults. This is useful when hosted users cannot read account settings. Never put private values in a browser file.

```ts
export const starter: StarterConfig = {
  brand: "Northline",
  accent: "#1656cd",
  shopName: "Northline AV",
  timezone: "America/Chicago",
  areas: ["jobs", "inventory"],
  tools: { today: true, clients: false, gear: true, pullSheets: true },
};
```

Choose one or more of `jobs`, `inventory` and `quotes`. The first allowed area becomes the home page. The tools switches control Crew today, Clients, Gear out and Pull sheets, including their direct URLs. Turn a switch off to remove that example. Visibility controls the interface. Stagera checks permissions independently on every request.

## Add a page in five steps

1. Choose a read in [the API map](ai-context.md). Check the scope and any hosted restrictions in the [README](../README.md). For example, a lead may see the job list even when job detail is unavailable.
2. Add a test using `installFakeApi` in [tests/ui/workspace.test.tsx](../tests/ui/workspace.test.tsx). Exercise loading, empty, success and permission denial. Include a second page for a list. Run the test before implementing the page to confirm it fails for the expected reason.
3. Create `src/pages/RunSheet.tsx`. This example needs only the existing fake events and the generated API types.

```tsx
import { PagedList } from "../components/PagedList";
import { stageraGet } from "../lib/api";

export function RunSheet() {
  return (
    <PagedList
      loading="Loading jobs"
      empty="No jobs found."
      load={(cursor) => stageraGet("/events", { query: { limit: 25, cursor } })}
    >
      {(jobs) => (
        <ul className="starter-surface">
          {jobs.map((job) => (
            <li key={job.id} className="starter-row">
              <strong>{job.name}</strong>
              <span>{job.venue}</span>
            </li>
          ))}
        </ul>
      )}
    </PagedList>
  );
}
```

4. Import the page in [src/extensions.tsx](../src/extensions.tsx) and replace the empty `extraPages` list. Use a unique path. A `nav` label adds a link in that area's navigation. For a detail page omit `nav` and access route values with `render: (params, query) => ...`.

```tsx
import { RunSheet } from "./pages/RunSheet";

export const extraPages: Route[] = [
  {
    path: "/run-sheet",
    area: "jobs",
    nav: "Run sheet",
    visible: (shop) => hasScope(shop, "events:read"),
    render: () => <RunSheet />,
  },
];
```

5. Run `npm run check`. Inspect the new page at `/run-sheet` in fake mode, then remove the route temporarily to verify the navigation test catches the missing link. Keep shared labels in `src/copy.ts`. If a list supports filters, give `PagedList` a React key based on the filter to reset cursor history.

## Add a section to a job

In `src/extensions.tsx`, `jobSections` contains two examples, Venue contact and Job notes. Each has a unique id, a heading, a visibility function and a React component receiving the loaded job. Remove either object to disable it or set `jobSections` to `[]` to remove both. A section that needs more data should use its own `useRead`, loading and error states. This keeps an inaccessible read from blocking the rest of the job.

## Work with different roles

See [the hosted UI fixtures](../tests/ui/workspace.test.tsx). A crew member with empty scopes gets an identity-only view. A crew lead with `events:read` and `equipment:read` can browse jobs and open availability without job detail or prices. Check both the rendered links and the requests made. A hidden button alone cannot establish access control.

## Add a change

Only fake and local modes can change data. Copy [NewJob](../src/components/NewJob.tsx) or [AssignCrew](../src/components/AssignCrew.tsx). Check the mode and `enabledActions`. Ask the shop owner before editing `stagera.actions.json`. Pass the exact input to `prepare`, render `ConfirmAction` and refresh only after completion. Keep the confirmation visible until the person decides. If the result is uncertain, check Stagera before preparing another change.

## Optional agent status

Set `agentStatus: true` in [src/starter.ts](../src/starter.ts) and keep Jobs enabled.
Open **Agent status** under Jobs or visit `/agent-status`. Fake mode shows five
sample agents and never calls the agent API. Hosted staff sessions have no
Agents grant, so the page stays hidden and makes no request there.

In local mode the owner's existing connection needs the Agents grant
(`agents:write` even for reads), Agents access and an eligible seat.
This page only reads `GET /agents`. Front Desk and Quote Chaser have separate
settings, so check their switches in Stagera. A live status describes the
configured mode. It does not verify recent runs or accuracy. The review link
opens the main Stagera app in a separate tab. Check the workspace before acting.
