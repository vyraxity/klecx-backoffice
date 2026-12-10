"use client";

import { createContext, useContext } from "react";
import type { Permission } from "@/lib/permissions/catalog";

/**
 * The signed-in admin's permissions for client components. The console layout
 * provides them (read from the database on each request). `<Can>` only hides
 * what someone can't use: the server re-checks every action.
 */
const PermissionsContext = createContext<ReadonlySet<string>>(new Set());

export function PermissionsProvider({
  permissions,
  children,
}: {
  permissions: readonly Permission[];
  children: React.ReactNode;
}) {
  return (
    <PermissionsContext.Provider value={new Set(permissions)}>
      {children}
    </PermissionsContext.Provider>
  );
}

export function usePermissions(): ReadonlySet<string> {
  return useContext(PermissionsContext);
}

/** Renders `children` when the admin holds `permission` (any of them, for an array), else `fallback`. */
export function Can({
  permission,
  children,
  fallback = null,
}: {
  permission: Permission | readonly Permission[];
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const held = usePermissions();
  const wanted: readonly Permission[] =
    typeof permission === "string" ? [permission] : permission;
  return <>{wanted.some((p) => held.has(p)) ? children : fallback}</>;
}
