import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Global person search in the top bar (guide Steps 1.4, 4.1). A plain GET
 * form to `/people?q=` (works without JavaScript); a single exact match there
 * opens the person. Shown only to admins with `users.read`.
 */
export function GlobalSearch({ className }: { className?: string }) {
  return (
    <form
      role="search"
      action="/people"
      method="get"
      className={cn("relative w-full max-w-xs", className)}
    >
      <Search
        aria-hidden="true"
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2"
      />
      <input
        type="search"
        name="q"
        maxLength={320}
        autoComplete="off"
        aria-label="Search people by email, username, user id or Creem id"
        placeholder="Search people…"
        className="bg-background placeholder:text-muted-foreground focus-visible:ring-ring h-8 w-full rounded-md border pr-3 pl-8 text-xs focus-visible:ring-2 focus-visible:outline-none sm:text-sm"
      />
    </form>
  );
}
