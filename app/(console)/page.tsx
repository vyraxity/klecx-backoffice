import { requireAdmin } from "@/server/auth/session";

/**
 * Placeholder home. Step 1.4 builds the console shell around it and Step 3.3
 * fills the overview.
 */
export default async function HomePage() {
  const admin = await requireAdmin();
  return (
    <div className="flex items-center justify-center p-6 py-20">
      <div className="max-w-md text-center">
        <h1 className="text-2xl font-semibold">Klecx Backoffice</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Signed in as {admin.email}. The console&apos;s screens arrive in the next steps.
        </p>
      </div>
    </div>
  );
}
