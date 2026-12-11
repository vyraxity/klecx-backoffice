import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { searchPeople } from "@/server/services/people";
import { klecxResult } from "@/server/klecx/page-result";
import { personPath } from "@/lib/routes/people";
import { DateTime, EmptyState, PageHeader } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { PersonStatusBadges } from "@/components/people/person-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const metadata: Metadata = { title: "People" };

const MATCHED_BY: Record<string, string> = {
  id: "User id",
  email: "Email",
  username: "Username",
  customer_id: "Creem customer id",
  subscription_id: "Creem subscription id",
  email_prefix: "Email starts with",
};

/**
 * People → search (guide Step 4.1, `users.read`). By exact email, username,
 * Klecx user id, Creem customer or subscription id; by email prefix only with
 * `users.pii`. A single exact match opens the person directly.
 */
export default async function PeoplePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { admin, access } = await requirePermission("users.read");
  const { q: rawQ } = await searchParams;
  const q = (rawQ ?? "").trim().slice(0, 320);
  const pii = access.permissions.has("users.pii");

  const result = q
    ? await klecxResult(async () =>
        searchPeople(await actorFromSession(admin, await headers()), q)
      )
    : null;
  const items = result?.data?.items ?? [];
  if (items.length === 1 && items[0]!.matchedBy !== "email_prefix") {
    redirect(personPath(items[0]!.id));
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="People"
        description={
          pii
            ? "Find a Klecx account by email (or the start of one, 3+ characters), username, user id, or a Creem customer or subscription id."
            : "Find a Klecx account by exact email, username, user id, or a Creem customer or subscription id. Emails are masked without the users.pii permission."
        }
      />
      <form
        role="search"
        action="/people"
        method="get"
        className="mb-6 flex gap-2"
      >
        <label htmlFor="people-q" className="sr-only">
          Search people
        </label>
        <Input
          id="people-q"
          name="q"
          type="search"
          defaultValue={q}
          maxLength={320}
          autoComplete="off"
          placeholder="Email, username, user id or Creem id"
          className="max-w-md"
        />
        <Button type="submit">Search</Button>
      </form>

      {result?.error ? (
        <KlecxErrorBox error={result.error} />
      ) : !q ? null : items.length === 0 ? (
        <EmptyState
          title="Nobody found"
          description={
            pii
              ? "Check the spelling, or search by user id or Creem id."
              : "Only exact matches are found without users.pii: the full email, username, user id or Creem id."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <caption className="sr-only">Search results for {q}</caption>
            <thead className="bg-muted/50 text-left">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  Email
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Username
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Plan
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Status
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Joined
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Matched by
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="px-3 py-2">
                    <Link
                      href={personPath(p.id)}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {p.email}
                    </Link>
                    <div className="text-muted-foreground font-mono text-xs">
                      {p.id}
                    </div>
                  </td>
                  <td className="px-3 py-2">{p.username ?? "—"}</td>
                  <td className="px-3 py-2">{p.plan}</td>
                  <td className="px-3 py-2">
                    <PersonStatusBadges status={p.status} />
                  </td>
                  <td className="px-3 py-2">
                    <DateTime value={p.createdAt} format="date" />
                  </td>
                  <td className="text-muted-foreground px-3 py-2">
                    {MATCHED_BY[p.matchedBy] ?? p.matchedBy}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {result?.data?.truncated ? (
            <p className="text-muted-foreground border-t px-3 py-2 text-xs">
              More people match: showing the first 20. Type more of the email.
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
