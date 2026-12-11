import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Global search placeholder in the top bar (guide Step 1.4). Step 4.1 replaces
 * this with live person search (email, username, user id); rendered disabled
 * until then so no control claims to work before its backend exists.
 */
export function GlobalSearchPlaceholder({ className }: { className?: string }) {
  return (
    <div className={cn("relative w-full max-w-xs", className)}>
      <Search
        aria-hidden="true"
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 opacity-60"
      />
      <input
        type="search"
        disabled
        aria-label="Global search (available in a later step)"
        placeholder="Search people… (coming soon)"
        title="Person search arrives in Step 4.1"
        className="bg-muted/50 text-muted-foreground placeholder:text-muted-foreground h-8 w-full cursor-not-allowed rounded-md border pr-3 pl-8 text-xs opacity-70 sm:text-sm"
      />
    </div>
  );
}
