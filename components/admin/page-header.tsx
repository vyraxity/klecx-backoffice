import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge, type StatusTone } from "@/components/shared/status-badge";

/**
 * Compatibility wrappers for Step 1.3 screens (and parallel Step 2.2).
 * Prefer `PageHeader` and `StatusBadge` from `@/components/shared`.
 */
export const PageTitle = PageHeader;

const LEGACY_TONE: Record<"neutral" | "good" | "bad" | "warn", StatusTone> = {
  neutral: "neutral",
  good: "success",
  bad: "danger",
  warn: "warning",
};

export function StatusPill({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "neutral" | "good" | "bad" | "warn";
}) {
  return <StatusBadge tone={LEGACY_TONE[tone]}>{children}</StatusBadge>;
}
