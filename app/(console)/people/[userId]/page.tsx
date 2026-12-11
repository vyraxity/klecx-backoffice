import type { Metadata } from "next";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { OVERVIEW_PANELS } from "@/components/people/overview";
import { loadActor, loadPerson } from "./load";

export const metadata: Metadata = { title: "Person" };

/**
 * Person → Overview (guide Step 4.1, `users.read`): state, account, plan and
 * credits, counts, sign-in IPs (four eyes) and recent activity. Panels come
 * from `components/people/overview`.
 */
export default async function PersonOverviewPage({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  const { access } = await requirePermission("users.read");
  const userId = decodeURIComponent((await params).userId);
  const person = await klecxResult(() => loadPerson(userId));
  // The layout shows Klecx's error.
  if (!person.data) return null;
  const actor = await loadActor();
  const panels = OVERVIEW_PANELS.filter(
    (p) =>
      p.anyOf.length === 0 || p.anyOf.some((x) => access.permissions.has(x))
  );
  return (
    <div className="flex flex-col gap-4">
      {panels.map(({ key, Panel }) => (
        <Panel key={key} userId={userId} person={person.data} actor={actor} />
      ))}
    </div>
  );
}
