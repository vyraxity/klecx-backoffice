"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import type { AppEnv } from "@/lib/env/app-env";
import type { NavGroupSection } from "@/lib/permissions/nav";
import type { Theme } from "@/lib/theme";
import { Button } from "@/components/ui/button";
import { EnvironmentBadge } from "@/components/layout/environment-badge";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { ThemeSwitcher } from "@/components/layout/theme-switcher";
import { GlobalSearch } from "@/components/layout/global-search";
import { AdminMenu } from "@/components/layout/admin-menu";
import { useModalFocus } from "@/lib/a11y/use-modal-focus";

export type ConsoleShellProps = {
  env: AppEnv;
  initialTheme: Theme;
  admin: {
    name: string;
    email: string;
    roles: readonly string[];
  };
  nav: readonly NavGroupSection[];
  signOutAction: () => Promise<void>;
  /** Show the person search (the admin holds `users.read`, Step 4.1). */
  canSearchPeople?: boolean;
  /** Optional top-bar banner slot (e.g. Step 6.1 paused-feature alert). */
  banner?: React.ReactNode;
  children: React.ReactNode;
};

/**
 * Consistent frame for every console screen (guide Step 1.4): fixed sidebar on
 * desktop, slide-over drawer on mobile, sticky top bar with environment badge,
 * person search (with `users.read`), theme toggle, and admin menu.
 */
export function ConsoleShell({
  env,
  initialTheme,
  admin,
  nav,
  signOutAction,
  canSearchPeople = false,
  banner,
  children,
}: ConsoleShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  // Focus moves into the drawer (its close button), stays there, Escape
  // closes it, and focus returns to the menu button.
  useModalFocus(mobileOpen, drawerRef, () => setMobileOpen(false));

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main-content"
        className="bg-primary text-primary-foreground sr-only fixed top-3 left-3 z-50 rounded-md px-3 py-2 text-sm font-medium focus:not-sr-only"
      >
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      <aside
        aria-label="Sidebar"
        className="bg-sidebar hidden w-60 shrink-0 flex-col border-r lg:fixed lg:inset-y-0 lg:flex"
      >
        <div className="flex h-14 items-center gap-2 border-b px-4">
          <Link
            href="/"
            className="truncate text-sm font-semibold tracking-tight"
          >
            Klecx Backoffice
          </Link>
        </div>
        <SidebarNav sections={nav} />
        <div className="text-muted-foreground border-t px-4 py-3 text-xs">
          Vyraxity internal console
        </div>
      </aside>

      {/* Mobile navigation drawer */}
      {mobileOpen ? (
        <div
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
          className="fixed inset-0 z-50 flex bg-black/50 lg:hidden"
        >
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="bg-sidebar flex h-full w-64 max-w-[85vw] flex-col border-r shadow-xl"
          >
            <div className="flex h-14 items-center justify-between border-b px-4">
              <Link
                href="/"
                onClick={() => setMobileOpen(false)}
                className="truncate text-sm font-semibold tracking-tight"
              >
                Klecx Backoffice
              </Link>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close navigation menu"
                data-autofocus
                onClick={() => setMobileOpen(false)}
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </Button>
            </div>
            <SidebarNav
              sections={nav}
              onNavigate={() => setMobileOpen(false)}
            />
          </div>
        </div>
      ) : null}

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="bg-background/95 sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b px-4 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
              className="lg:hidden"
            >
              <Menu aria-hidden="true" className="h-5 w-5" />
            </Button>
            <Link
              href="/"
              className="truncate text-sm font-semibold tracking-tight lg:hidden"
            >
              Klecx Backoffice
            </Link>
            <EnvironmentBadge env={env} />
          </div>

          <div className="hidden flex-1 justify-center px-2 md:flex">
            {canSearchPeople ? <GlobalSearch /> : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <ThemeSwitcher initialTheme={initialTheme} />
            <AdminMenu admin={admin} signOutAction={signOutAction} />
          </div>
        </header>

        {banner}

        <main id="main-content" className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}
