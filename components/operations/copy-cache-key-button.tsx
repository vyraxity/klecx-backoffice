"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** Copies a full 64-character speech cache diagnostic ID to the clipboard. */
export function CopyCacheKeyButton({ cacheKey }: { cacheKey: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard?.writeText(cacheKey);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        } catch {
          // Ignore clipboard permission failure
        }
      }}
      aria-label={`Copy diagnostic ID ${cacheKey.slice(0, 12)}`}
      title="Copy full diagnostic ID"
      className="text-muted-foreground hover:text-foreground hover:bg-muted inline-flex h-6 w-6 items-center justify-center rounded"
    >
      {copied ? (
        <Check className="h-3.5 w-3.5" aria-hidden />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden />
      )}
    </button>
  );
}
