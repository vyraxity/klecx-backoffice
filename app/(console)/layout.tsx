import { cookies } from "next/headers";
import { requireAdmin } from "@/server/auth/session";
import { getAdminAccess } from "@/server/authz/permissions";
import { db } from "@/server/db/client";
import { navFor } from "@/lib/permissions/nav";
import { parseTheme, THEME_COOKIE_NAME } from "@/lib/theme";
import { PermissionsProvider } from "@/components/permissions/can";
import { getEnv } from "@/server/env";
import { SessionKeepAlive } from "@/components/auth/session-keep-alive";
import { ConsoleShell } from "@/components/layout/console-shell";
import { PausedFeaturesBanner } from "@/components/layout/paused-features-banner";
import { getPausedFeaturesForBanner } from "@/server/services/features";
import { signOutAction } from "./actions";

/**
 * Every console page: signed in, active, two-factor on (`requireAdmin()`).
 * Pages and server actions still call `requirePermission()` themselves (a
 * layout doesn't run for server actions). Navigation is filtered from the
 * admin's permissions via `navFor()`.
 */
export default async function ConsoleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await requireAdmin();
  const { APP_ENV } = getEnv();
  const [access, roleRows, cookieStore] = await Promise.all([
    getAdminAccess(admin.id),
    db.adminRole.findMany({
      where: { adminId: admin.id },
      select: { role: { select: { name: true } } },
      orderBy: { grantedAt: "asc" },
    }),
    cookies(),
  ]);
  const nav = navFor(access.permissions);
  const initialTheme = parseTheme(cookieStore.get(THEME_COOKIE_NAME)?.value);
  const pausedFeatures = access.permissions.has("features.read")
    ? await getPausedFeaturesForBanner({
        adminId: admin.id,
        sessionId: admin.sessionId,
        email: admin.email,
        access,
      })
    : [];

  return (
    <PermissionsProvider permissions={[...access.permissions]}>
      <SessionKeepAlive />
      <ConsoleShell
        env={APP_ENV}
        initialTheme={initialTheme}
        admin={{
          name: admin.name,
          email: admin.email,
          roles: roleRows.map((r) => r.role.name),
        }}
        nav={nav}
        canSearchPeople={access.permissions.has("users.read")}
        signOutAction={signOutAction}
        banner={
          pausedFeatures.length > 0 ? (
            <PausedFeaturesBanner paused={pausedFeatures} />
          ) : undefined
        }
      >
        {children}
      </ConsoleShell>
    </PermissionsProvider>
  );
}
