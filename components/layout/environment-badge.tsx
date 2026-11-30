import { cn } from "@/lib/utils";
import { APP_ENV_LABEL, type AppEnv } from "@/lib/env/app-env";

const STYLES: Record<AppEnv, string> = {
  local: "bg-env-local text-env-local-foreground",
  preview: "bg-env-preview text-env-preview-foreground",
  production: "bg-env-production text-env-production-foreground",
};

/**
 * Which environment this backoffice manages (guide A6), on every page, so
 * nobody suspends a real person while thinking they're on preview.
 */
export function EnvironmentBadge({ env, className }: { env: AppEnv; className?: string }) {
  return (
    <span
      data-env={env}
      title={`This backoffice manages the ${env} Klecx environment`}
      className={cn(
        "inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-semibold tracking-wide",
        STYLES[env],
        className
      )}
    >
      {APP_ENV_LABEL[env]}
    </span>
  );
}
