import "server-only";
import { cache } from "react";
import { actorFor } from "@/server/authz/permissions";
import { getPerson } from "@/server/services/people";

/**
 * Per-request caches for the person page: the layout and the tab page share
 * one actor and one Klecx call, so one page view writes one `user.viewed` row.
 */
export const loadActor = cache(actorFor);

export const loadPerson = cache(async (userId: string) =>
  getPerson(await loadActor(), userId)
);
