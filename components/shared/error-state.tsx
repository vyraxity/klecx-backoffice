"use client";

import { useState } from "react";
import { AlertCircle, Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ErrorStateProps = {
  title?: string;
  message: string;
  /** Backoffice or Klecx request id so staff can trace logs (guide Step 1.4). */
  requestId?: string | null;
  onRetry?: () => void;
  retryLabel?: string;
  action?: React.ReactNode;
  className?: string;
};

/** Error card showing the message, the traceable request id, and an optional retry action. */
export function ErrorState({
  title = "Something went wrong",
  message,
  requestId,
  onRetry,
  retryLabel = "Try again",
  action,
  className,
}: ErrorStateProps) {
  const [copied, setCopied] = useState(false);

  async function copyRequestId() {
    if (!requestId || typeof navigator === "undefined" || !navigator.clipboard)
      return;
    try {
      await navigator.clipboard.writeText(requestId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable in this context; the code remains selectable.
    }
  }

  return (
    <div
      role="alert"
      className={cn(
        "border-danger/30 bg-danger/5 rounded-lg border p-4 sm:p-5",
        className
      )}
    >
      <div className="flex items-start gap-3">
        <AlertCircle
          aria-hidden="true"
          className="text-danger mt-0.5 h-5 w-5 shrink-0"
        />
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <h2 className="text-danger text-sm font-semibold">{title}</h2>
            <p className="text-foreground mt-0.5 text-sm">{message}</p>
          </div>
          {requestId ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">Request ID:</span>
              <code
                data-testid="error-request-id"
                className="bg-muted rounded px-1.5 py-0.5 font-mono break-all"
              >
                {requestId}
              </code>
              <button
                type="button"
                onClick={copyRequestId}
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs transition-colors"
                aria-label="Copy request ID"
              >
                {copied ? (
                  <>
                    <Check aria-hidden="true" className="h-3.5 w-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
          ) : null}
          {onRetry || action ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {onRetry ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onRetry}
                >
                  {retryLabel}
                </Button>
              ) : null}
              {action}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
