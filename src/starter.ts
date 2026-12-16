// Shop defaults. See docs/customize.md for page and job section examples.
export type Area = "jobs" | "inventory" | "quotes";
export type StarterConfig = {
  brand: string;
  agentStatus?: boolean;
  accent: string;
  shopName?: string;
  timezone?: string;
  areas: readonly Area[];
  tools: { today: boolean; clients: boolean; gear: boolean; pullSheets: boolean };
};

export const starter: StarterConfig = {
  brand: "Stagera",
  agentStatus: false,
  accent: "#1656cd",
  areas: ["jobs", "inventory", "quotes"],
  tools: { today: true, clients: true, gear: true, pullSheets: true },
};
