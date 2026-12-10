import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/server/auth/session";

export const metadata: Metadata = { title: "No access" };

/** Where `requirePermission()` sends an admin without the page's permission. */
export default async function ForbiddenPage() {
  await requireAdmin();
  return (
    <div className="mx-auto max-w-md p-6 py-20 text-center">
      <h1 className="text-2xl font-semibold">
        You don&apos;t have access to this page
      </h1>
      <p className="text-muted-foreground mt-2 text-sm">
        Your roles don&apos;t include the permission it needs. Ask the Owner or
        an Admin if you need it.
      </p>
      <Link
        href="/"
        className="mt-6 inline-block text-sm underline underline-offset-4"
      >
        Back to the overview
      </Link>
    </div>
  );
}
