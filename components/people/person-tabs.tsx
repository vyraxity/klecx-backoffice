"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** The person page's tabs (sub-routes); the current one is marked for screen readers. */
export function PersonTabs({
  tabs,
}: {
  tabs: { tab: string; label: string; href: string }[];
}) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Person sections"
      className="flex gap-4 overflow-x-auto border-b text-sm"
    >
      {tabs.map((t) => {
        const current = pathname === t.href;
        return (
          <Link
            key={t.tab}
            href={t.href}
            aria-current={current ? "page" : undefined}
            className={`-mb-px shrink-0 border-b-2 px-1 py-2 ${current ? "border-foreground font-medium" : "text-muted-foreground hover:text-foreground border-transparent"}`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
