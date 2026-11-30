import { requireAdmin } from "@/server/auth/session";
import { getEnv } from "@/server/env";
import { EnvironmentBadge } from "@/components/layout/environment-badge";
import { SessionKeepAlive } from "@/components/auth/session-keep-alive";
import { Button } from "@/components/ui/button";
import { signOutAction } from "./actions";

/**
 * Every console page: signed in, active, two-factor on (`requireAdmin()`).
 * Pages and server actions still call `requireAdmin()` themselves (a layout
 * doesn't run for server actions). The full shell comes with Step 1.4.
 */
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const { APP_ENV } = getEnv();
  return (
    <div className="flex min-h-dvh flex-col">
      <SessionKeepAlive />
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="font-semibold">Klecx Backoffice</span>
          <EnvironmentBadge env={APP_ENV} />
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden text-muted-foreground sm:inline">{admin.name || admin.email}</span>
          <form action={signOutAction}>
            <Button type="submit" variant="outline" size="sm">
              Sign out
            </Button>
          </form>
        </div>
      </header>
      <main id="main-content" className="flex-1">
        {children}
      </main>
    </div>
  );
}
