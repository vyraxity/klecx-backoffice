import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Actor } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listBillingEvents } from "@/server/services/billing-events";
import { StatusBadge } from "@/components/shared";

/**
 * Overview card (guide Step 5.3, `billing.read`): how many billing events need
 * a person (failed, stuck, or ignored for a reason Klecx lists), linking to
 * the Events inbox.
 */
export async function BillingAttentionCard({ actor }: { actor: Actor }) {
  const res = await klecxResult(() => listBillingEvents(actor, { attention: true, limit: 1 }));
  const count = res.data?.attentionCount ?? null;
  return (
    <section aria-labelledby="billing-attention-heading" className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
      <div className="flex flex-col gap-1">
        <h2 id="billing-attention-heading" className="text-sm font-semibold">
          Billing events needing attention
        </h2>
        {res.error ? (
          <p className="text-muted-foreground text-sm">Couldn&apos;t reach Klecx ({res.error.message}).</p>
        ) : (
          <p className="flex items-center gap-2 text-sm">
            <StatusBadge tone={count ? "danger" : "success"} dot>
              {count === 0 ? "None" : (count ?? 0).toLocaleString("en-US")}
            </StatusBadge>
            <span className="text-muted-foreground">Failed, stuck, or matched nobody / the wrong plan.</span>
          </p>
        )}
      </div>
      <Link
        href="/billing/events"
        className="hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors"
      >
        Open the inbox
        <ArrowRight aria-hidden="true" className="h-4 w-4" />
      </Link>
    </section>
  );
}
