"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  AtSign,
  Ban,
  UserX,
  BarChart3,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  DollarSign,
  KeyRound,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  Plug,
  Receipt,
  RefreshCw,
  ScrollText,
  SlidersHorizontal,
  Shield,
  Target,
  ToggleLeft,
  Timer,
  Trophy,
  Users,
  Volume2,
  type LucideIcon,
  Inbox,
  Bell,
} from "lucide-react";
import type { NavGroupSection, NavIconName } from "@/lib/permissions/nav";
import { cn } from "@/lib/utils";

const ICONS: Record<NavIconName, LucideIcon> = {
  "layout-dashboard": LayoutDashboard,
  users: Users,
  "life-buoy": LifeBuoy,
  "credit-card": CreditCard,
  coins: Coins,
  inbox: Inbox,
  "dollar-sign": DollarSign,
  "bar-chart-3": BarChart3,
  layers: Layers,
  trophy: Trophy,
  activity: Activity,
  "check-circle": CheckCircle2,
  shield: Shield,
  "key-round": KeyRound,
  "scroll-text": ScrollText,
  plug: Plug,
  receipt: Receipt,
  sliders: SlidersHorizontal,
  "toggle-left": ToggleLeft,
  timer: Timer,
  "at-sign": AtSign,
  "user-x": UserX,
  clock: Clock,
  ban: Ban,
  "refresh-cw": RefreshCw,
  target: Target,
  "volume-2": Volume2,
  bell: Bell,
};

export function isNavItemActive(
  pathname: string,
  href: string,
  exact = false,
  exclude: readonly string[] = []
): boolean {
  if (href === "/" || exact) return pathname === href;
  if (exclude.some((x) => pathname === x || pathname.startsWith(`${x}/`)))
    return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Permission-filtered sidebar navigation (guide Step 1.4). Groups with no
 * visible screens are already omitted by `navFor()`.
 */
export function SidebarNav({
  sections,
  onNavigate,
}: {
  sections: readonly NavGroupSection[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname() || "/";

  return (
    <nav
      aria-label="Console navigation"
      className="flex-1 overflow-y-auto px-3 py-4"
    >
      <div className="space-y-5">
        {sections.map((section) => (
          <div key={section.group}>
            <p className="text-muted-foreground mb-1.5 px-2 text-xs font-semibold tracking-wider uppercase">
              {section.group}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isNavItemActive(pathname, item.href, item.exact, item.exclude);
                const Icon = item.icon ? ICONS[item.icon] : null;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      onClick={onNavigate}
                      className={cn(
                        "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "text-sidebar-foreground hover:bg-muted"
                      )}
                    >
                      {Icon ? (
                        <Icon
                          aria-hidden="true"
                          className={cn(
                            "h-4 w-4 shrink-0",
                            active ? "opacity-100" : "opacity-70"
                          )}
                        />
                      ) : null}
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
