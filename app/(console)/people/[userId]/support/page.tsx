import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listSupportTickets } from "@/server/services/support";
import { personPath } from "@/lib/routes/people";
import { EmptyState } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { TicketTable } from "@/components/support/ticket-table";
import { buttonVariants } from "@/components/ui/button";
import { loadActor } from "../load";

export const metadata: Metadata = { title: "Person support" };

/**
 * Person → Support (guide Step 4.5, `support.read`): the support requests
 * this person sent while signed in, newest first. Requests sent signed out
 * carry only the email they typed: find them in the inbox.
 */
export default async function PersonSupportPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<{ cursor?: string }>;
}) {
  await requirePermission("support.read");
  const userId = decodeURIComponent((await params).userId);
  const { cursor } = await searchParams;
  const actor = await loadActor();
  const result = await klecxResult(() =>
    listSupportTickets(actor, { userId, order: "newest", cursor })
  );
  const base = personPath(userId, "support");

  return (
    <section aria-labelledby="support-heading" className="space-y-4">
      <h2 id="support-heading" className="font-medium">
        Support requests
      </h2>
      {result.error ? (
        <KlecxErrorBox error={result.error} />
      ) : result.data.items.length === 0 ? (
        <EmptyState
          title="No support requests"
          description="This person hasn't sent a support request while signed in. Requests sent signed out are in the inbox, by the email typed."
        />
      ) : (
        <>
          <TicketTable
            items={result.data.items}
            caption="This person's support requests"
            showPerson={false}
          />
          <div className="flex gap-2">
            {cursor ? (
              <Link href={base} className={buttonVariants({ variant: "outline", size: "sm" })}>
                First page
              </Link>
            ) : null}
            {result.data.nextCursor ? (
              <Link
                href={`${base}?cursor=${encodeURIComponent(result.data.nextCursor)}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Next page
              </Link>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
