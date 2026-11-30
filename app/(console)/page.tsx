import { EnvironmentBadge } from "@/components/layout/environment-badge";
import { getEnv } from "@/server/env";

/**
 * Placeholder home. Step 1.2 puts it behind sign-in, Step 1.4 builds the
 * console shell around it and Step 3.3 fills the overview.
 */
export default function HomePage() {
  const { APP_ENV } = getEnv();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3 sm:px-6">
        <span className="font-semibold">Klecx Backoffice</span>
        <EnvironmentBadge env={APP_ENV} />
      </header>
      <main id="main-content" className="flex flex-1 items-center justify-center p-6">
        <div className="max-w-md text-center">
          <h1 className="text-2xl font-semibold">Klecx Backoffice</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            The internal admin console for Klecx. Sign-in arrives in the next step.
          </p>
        </div>
      </main>
    </div>
  );
}
