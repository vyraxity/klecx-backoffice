"use client";

import { useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  applyThemeToDocument,
  persistThemeCookie,
  type Theme,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

const OPTIONS: readonly {
  value: Theme;
  label: string;
  Icon: typeof Sun;
}[] = [
  { value: "light", label: "Light theme", Icon: Sun },
  { value: "dark", label: "Dark theme", Icon: Moon },
  { value: "system", label: "System theme", Icon: Monitor },
];

/**
 * Light / dark / system theme toggle (guide Step 1.4). Updates
 * `document.documentElement.dataset.theme` immediately and persists the choice
 * in a cookie so the server renders the right theme on reload with zero FOUC
 * and zero inline scripts.
 */
export function ThemeSwitcher({
  initialTheme = "system",
  className,
}: {
  initialTheme?: Theme;
  className?: string;
}) {
  const [theme, setTheme] = useState<Theme>(initialTheme);

  function select(next: Theme) {
    setTheme(next);
    applyThemeToDocument(next);
    persistThemeCookie(next);
  }

  return (
    <div
      role="group"
      aria-label="Theme"
      className={cn(
        "bg-muted/60 inline-flex items-center rounded-md border p-0.5",
        className
      )}
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = theme === value;
        return (
          <button
            key={value}
            type="button"
            aria-label={label}
            aria-pressed={active}
            title={label}
            onClick={() => select(value)}
            className={cn(
              "inline-flex h-7 w-7 items-center justify-center rounded-sm transition-colors",
              active
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        );
      })}
    </div>
  );
}
