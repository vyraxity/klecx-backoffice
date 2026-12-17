import type { Permission } from "@/lib/permissions/catalog";
import { personPath, type PersonTab } from "@/lib/routes/people";

/**
 * The person page's tabs (guide Step 4.1), filtered by permission. A tab is
 * listed only once its page exists (rule 10: a link exists only when it
 * works). **Adding a tab** (Steps 4.4, 4.5, 5.1, 5.2…): create
 * `app/(console)/people/[userId]/<tab>/page.tsx` (it calls
 * `requirePermission(...)` and `loadPerson()`), add one entry here with its
 * `order`, and its URL to `lib/permissions/routes.ts`. Nothing else changes.
 *
 * Guide order: Overview, Billing, Credits, Costs, Support, Exports, History.
 */
export type PersonTabEntry = {
  tab: PersonTab;
  label: string;
  /** Shown when the admin holds any of these. */
  anyOf: readonly Permission[];
  /** Position (gaps leave room for the later tabs). */
  order: number;
};

export const PERSON_TAB_REGISTRY: readonly PersonTabEntry[] = [
  { tab: "overview", label: "Overview", anyOf: ["users.read"], order: 10 },
  { tab: "billing", label: "Billing", anyOf: ["billing.read"], order: 20 },
  { tab: "credits", label: "Credits", anyOf: ["credits.read"], order: 30 },
  { tab: "costs", label: "Costs", anyOf: ["costs.accounts"], order: 40 },
  { tab: "support", label: "Support", anyOf: ["support.read"], order: 50 },
  { tab: "exports", label: "Exports", anyOf: ["exports.manage"], order: 60 },
  { tab: "audit", label: "History", anyOf: ["users.read"], order: 90 },
];

export type VisiblePersonTab = PersonTabEntry & { href: string };

/** The tabs this admin can open for `userId`, in order. */
export function personTabsFor(
  userId: string,
  permissions: Iterable<string>,
  registry: readonly PersonTabEntry[] = PERSON_TAB_REGISTRY
): VisiblePersonTab[] {
  const held = new Set(permissions);
  return registry
    .filter((t) => t.anyOf.some((p) => held.has(p)))
    .sort((a, b) => a.order - b.order)
    .map((t) => ({ ...t, href: personPath(userId, t.tab) }));
}
