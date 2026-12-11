"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  LogOut,
  MonitorSmartphone,
  ShieldCheck,
  User,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type AdminMenuProps = {
  admin: {
    name: string;
    email: string;
    roles: readonly string[];
  };
  signOutAction: () => Promise<void>;
};

function initialsOf(name: string, email: string): string {
  const source = name.trim() || email.trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase() || "AD";
}

/**
 * Signed-in staff member menu in the top bar (guide Step 1.4): profile,
 * two-factor, sessions, and sign out.
 */
export function AdminMenu({ admin, signOutAction }: AdminMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const displayName = admin.name || admin.email;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const items = () => [
    ...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
      []),
  ];

  // Menu-button keyboard pattern: focus the first item on open, arrows /
  // Home / End move between items, Escape closes and returns to the button.
  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    function onPointerDown(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (e.key === "Tab") {
        setOpen(false);
        return;
      }
      const list = items();
      if (list.length === 0) return;
      const at = list.indexOf(document.activeElement as HTMLElement);
      let next: number | null = null;
      if (e.key === "ArrowDown") next = at < 0 ? 0 : (at + 1) % list.length;
      else if (e.key === "ArrowUp")
        next = at < 0 ? list.length - 1 : (at - 1 + list.length) % list.length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = list.length - 1;
      if (next !== null) {
        e.preventDefault();
        list[next]!.focus();
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="hover:bg-muted inline-flex h-9 items-center gap-2 rounded-md border px-2 text-sm transition-colors"
      >
        <span
          aria-hidden="true"
          className="bg-primary text-primary-foreground inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
        >
          {initialsOf(admin.name, admin.email)}
        </span>
        <span className="hidden max-w-36 truncate font-medium sm:inline">
          {displayName}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "text-muted-foreground h-3.5 w-3.5 transition-transform",
            open && "rotate-180"
          )}
        />
      </button>

      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Account menu"
          className="bg-card text-card-foreground absolute end-0 z-40 mt-1.5 w-60 rounded-lg border py-1 shadow-lg"
        >
          <div className="border-b px-3 py-2.5">
            <p className="truncate text-sm font-medium">{displayName}</p>
            {admin.name ? (
              <p className="text-muted-foreground truncate text-xs">
                {admin.email}
              </p>
            ) : null}
            {admin.roles.length > 0 ? (
              <p className="text-muted-foreground mt-1 truncate text-xs">
                {admin.roles.join(", ")}
              </p>
            ) : null}
          </div>

          <div className="py-1">
            <Link
              href="/account#profile"
              role="menuitem"
              tabIndex={-1}
              onClick={() => setOpen(false)}
              className="hover:bg-muted flex items-center gap-2.5 px-3 py-2 text-sm transition-colors"
            >
              <User
                aria-hidden="true"
                className="text-muted-foreground h-4 w-4 shrink-0"
              />
              Profile
            </Link>
            <Link
              href="/account#two-factor"
              role="menuitem"
              tabIndex={-1}
              onClick={() => setOpen(false)}
              className="hover:bg-muted flex items-center gap-2.5 px-3 py-2 text-sm transition-colors"
            >
              <ShieldCheck
                aria-hidden="true"
                className="text-muted-foreground h-4 w-4 shrink-0"
              />
              Two-factor
            </Link>
            <Link
              href="/account#sessions"
              role="menuitem"
              tabIndex={-1}
              onClick={() => setOpen(false)}
              className="hover:bg-muted flex items-center gap-2.5 px-3 py-2 text-sm transition-colors"
            >
              <MonitorSmartphone
                aria-hidden="true"
                className="text-muted-foreground h-4 w-4 shrink-0"
              />
              Sessions
            </Link>
          </div>

          <div className="border-t py-1">
            <form action={signOutAction}>
              <button
                type="submit"
                role="menuitem"
                tabIndex={-1}
                className="hover:bg-muted text-danger flex w-full items-center gap-2.5 px-3 py-2 text-start text-sm transition-colors"
              >
                <LogOut aria-hidden="true" className="h-4 w-4 shrink-0" />
                Sign out
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
