/**
 * Canonical person-page URLs, agreed in Step 1.4 so Steps 3.3, 4.1–5.3 all
 * link to the same paths without depending on each other:
 * - `/people/[userId]` (Overview)
 * - `/people/[userId]/<tab>` (tabs as sub-routes)
 */

export const PERSON_TABS = [
  "overview",
  "billing",
  "credits",
  "costs",
  "support",
  "security",
  "exports",
  "audit",
] as const;

export type PersonTab = (typeof PERSON_TABS)[number];

/** Returns `/people/<userId>` for Overview, or `/people/<userId>/<tab>` for a tab sub-route. */
export function personPath(userId: string, tab?: PersonTab | string): string {
  const base = `/people/${encodeURIComponent(userId)}`;
  if (!tab || tab === "overview") return base;
  return `${base}/${encodeURIComponent(tab)}`;
}
