// Shop additions. Remove an entry here to turn it off. See docs/customize.md.
import type { ComponentType } from "react";
import type { Job } from "./api/shapes";
import { hasScope } from "./lib/access";
import type { ShopInfo } from "./lib/shop";
import type { Route } from "./routes";

import { AgentStatus, agentStatusVisible } from "./pages/AgentStatus";
import { starter } from "./starter";

export const extraPages: Route[] = [
  {
    area: "jobs", path: "/agent-status", nav: "Agent status",
    visible: (shop) => starter.agentStatus === true && agentStatusVisible(shop),
    render: () => <AgentStatus />,
  },
];

export type JobSection = {
  id: string;
  title: string;
  visible: (shop: ShopInfo, job: Job) => boolean;
  component: ComponentType<{ job: Job }>;
};

// These examples use fields already loaded for the job. No extra API calls.
export const jobSections: JobSection[] = [
  {
    id: "venue",
    title: "Venue contact",
    visible: (shop, job) => hasScope(shop, "events:read") &&
      Boolean(job.venue_address || job.venue_coordinator_name || job.venue_coordinator_phone),
    component: ({ job }) => (
      <>
        <p>{job.venue_address}</p>
        <p>{[job.venue_coordinator_name, job.venue_coordinator_phone].filter(Boolean).join(" · ")}</p>
      </>
    ),
  },
  {
    id: "notes",
    title: "Job notes",
    visible: (_, job) => Boolean(job.notes?.trim()),
    component: ({ job }) => <p className="whitespace-pre-wrap">{job.notes}</p>,
  },
];
