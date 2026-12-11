import type { KlecxUserDetail } from "@/lib/schemas/klecx/users";
import type { Actor } from "@/server/authz/permissions";

/** What every Overview panel gets (server components; they may fetch more). */
export type OverviewPanelProps = {
  userId: string;
  person: KlecxUserDetail;
  actor: Actor;
};
