import { EnvironmentBadge } from "@/components/layout/environment-badge";
import { getEnv } from "@/server/env";

/** Sign-in, invitation and two-factor pages: one narrow card, the environment always shown. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const { APP_ENV } = getEnv();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <span className="font-semibold">Klecx Backoffice</span>
        <EnvironmentBadge env={APP_ENV} />
      </header>
      <main id="main-content" className="flex flex-1 items-start justify-center px-4 py-10 sm:items-center">
        <div className="w-full max-w-md rounded-lg border bg-card p-6 text-card-foreground shadow-sm sm:p-8">
          {children}
        </div>
      </main>
    </div>
  );
}
