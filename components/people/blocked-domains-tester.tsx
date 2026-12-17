"use client";

import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/shared";
import { testEmailAgainstBlockedDomains } from "@/lib/people/blocked-domains";

/**
 * People → Blocked domains (Step 4.7): instant "test an address" box that
 * checks an email address or domain against both Klecx's built-in list and
 * the admin-managed table (including subdomains).
 */
export function BlockedDomainsTester({
  adminDomains,
  builtInDomains,
}: {
  adminDomains: readonly string[];
  builtInDomains: readonly string[];
}) {
  const [value, setValue] = useState("");
  const inputId = useId();
  const result = testEmailAgainstBlockedDomains(
    value,
    adminDomains,
    builtInDomains
  );

  return (
    <section
      aria-labelledby={`${inputId}-heading`}
      className="bg-card mb-6 rounded-lg border p-4"
    >
      <div className="mb-2">
        <h2 id={`${inputId}-heading`} className="text-sm font-medium">
          Test an address
        </h2>
        <p className="text-muted-foreground text-xs">
          Check whether an email address (or domain) would be refused at sign-up
          or email change. Subdomains of any blocked domain are refused too.
        </p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor={inputId} className="sr-only">
            Email address or domain to test
          </Label>
          <Input
            id={inputId}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="someone@sub.mailinator.com"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div
          aria-live="polite"
          className="flex min-h-9 items-center text-sm sm:min-w-64"
        >
          {result.kind === "empty" ? (
            <span className="text-muted-foreground text-xs">
              Enter an address to test.
            </span>
          ) : result.kind === "invalid" ? (
            <StatusBadge tone="warning">Not a valid email or domain</StatusBadge>
          ) : result.kind === "blocked" ? (
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="danger" dot>
                Blocked
              </StatusBadge>
              <span className="text-muted-foreground text-xs">
                Matches{" "}
                <code className="bg-muted text-foreground rounded px-1 py-0.5 font-mono">
                  {result.matchedDomain}
                </code>{" "}
                ({result.source === "builtin" ? "built-in list" : "admin list"})
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="success" dot>
                Allowed
              </StatusBadge>
              <span className="text-muted-foreground text-xs">
                <code className="bg-muted text-foreground rounded px-1 py-0.5 font-mono">
                  {result.domain}
                </code>{" "}
                is not blocked
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
