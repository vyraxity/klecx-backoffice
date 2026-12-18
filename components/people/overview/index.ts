import type { ComponentType } from "react";
import type { Permission } from "@/lib/permissions/catalog";
import type { OverviewPanelProps } from "./types";
import {
  AccountPanel,
  CountsPanel,
  PlanPanel,
  RecentActivityPanel,
  StatePanel,
} from "./summary-panels";
import { IpPanel } from "./ip-panel";
import { RecoveryPanel } from "./recovery-panel";
import { LimitHitsPanel } from "./limit-hits-panel";

/**
 * The person Overview's panels (guide Step 4.1), in order. **Adding a panel**
 * (a later step's summary, e.g. a billing or support box): put it in its own
 * file in this folder and add one line here; the Overview page renders every
 * panel whose permission the admin holds (`anyOf` empty = everyone who can
 * open Overview). Panels are server components and may fetch what they need.
 */
export type OverviewPanel = {
  key: string;
  anyOf: readonly Permission[];
  Panel: ComponentType<OverviewPanelProps>;
};

export const OVERVIEW_PANELS: readonly OverviewPanel[] = [
  { key: "state", anyOf: [], Panel: StatePanel },
  { key: "account", anyOf: [], Panel: AccountPanel },
  { key: "plan", anyOf: [], Panel: PlanPanel },
  { key: "counts", anyOf: [], Panel: CountsPanel },
  { key: "ips", anyOf: ["users.ip.request"], Panel: IpPanel },
  { key: "recovery", anyOf: ["users.security"], Panel: RecoveryPanel },
  { key: "limit-hits", anyOf: ["metrics.read"], Panel: LimitHitsPanel },
  { key: "recent", anyOf: [], Panel: RecentActivityPanel },
];

export type { OverviewPanelProps } from "./types";
