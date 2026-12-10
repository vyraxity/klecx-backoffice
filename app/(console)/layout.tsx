import Link from "next/link";
import { requireAdmin } from "@/server/auth/session";
import { getAdminAccess } from "@/server/authz/permissions";
import { navFor } from "@/lib/permissions/nav";
import { PermissionsProvider } from "@/components/permissions/can";
import { getEnv } from "@/server/env";
import { EnvironmentBadge } from "@/components/layout/environment-badge";
import { SessionKeepAlive } from "@/components/auth/session-keep-alive";
import { Button } from "@/components/ui/button";
import { signOutAction } from "./actions";

/**
 * Every console page: signed in, active, two-factor on (`requireAdmin()`).
 * Pages and server actions still call `requireAdmin()` themselves (a layout
 * doesn't run for server actions). The navigation comes from the admin's
 * permissions (`navFor()`); the full shell comes with Step 1.4.
 */
export default async function ConsoleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await requireAdmin();
  const { APP_ENV } = getEnv();
  const access = await getAdminAccess(admin.id);
  const nav = navFor(access.permissions);
  return (
    <PermissionsProvider permissions={[...access.permissions]}>
      <div className="flex min-h-dvh flex-col">
        <SessionKeepAlive />
        <header className="flex items-center justify-between gap-4 border-b px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="font-semibold">Klecx Backoffice</span>
            <EnvironmentBadge env={APP_ENV} />
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-muted-foreground hidden sm:inline">
              {admin.name || admin.email}
            </span>
            <form action={signOutAction}>
              <Button type="submit" variant="outline" size="sm">
                Sign out
              </Button>
            </form>
          </div>
        </header>
        <nav aria-label="Console" className="border-b px-4 py-2 sm:px-6">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {nav
              .flatMap((g) => g.items)
              .map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
          </ul>
        </nav>
        <main id="main-content" className="flex-1">
          {children}
        </main>
      </div>
    </PermissionsProvider>
  );
}
