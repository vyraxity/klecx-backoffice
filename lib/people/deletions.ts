import type { KlecxDeletion } from "@/lib/schemas/klecx/deletions";

/**
 * Step 4.4: whether Restore is offered for a deletion. Klecx restores only
 * while the 30 days run and no erase was attempted (a failed erase may already
 * have removed files); Klecx checks again.
 */
export function isRestorable(d: KlecxDeletion, now: number = Date.now()): boolean {
  return d.status === "pending" && !d.lastAttemptAt && Date.parse(d.purgeAfter) > now;
}
