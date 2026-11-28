// Every page of the app. To add one, add a file in src/pages and a line here.
// Entries with `nav` show in the top bar, in this order.
import type { ReactElement } from "react";
import { copy } from "./copy";
import { GearOutPage } from "./pages/GearOutPage";
import { JobPage } from "./pages/JobPage";
import { TodayPage } from "./pages/TodayPage";

export type Route = {
  path: string;
  nav?: string;
  render: (params: Record<string, string>) => ReactElement;
};

export const routes: Route[] = [
  { path: "/", nav: copy.topBar.today, render: () => <TodayPage /> },
  { path: "/gear", nav: copy.topBar.gearOut, render: () => <GearOutPage /> },
  { path: "/jobs/:id", render: (params) => <JobPage id={params.id ?? ""} /> },
];
