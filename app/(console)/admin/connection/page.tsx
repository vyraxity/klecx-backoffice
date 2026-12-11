import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { checkKlecxConnection } from "@/server/services/klecx-connection";
import { PageTitle, StatusPill } from "@/components/admin/page-header";
import { formatUtc } from "@/lib/format/date";

export const metadata: Metadata = { title: "Connection" };

/**
 * Admin → Connection (`settings.manage`, Step 2.2): checks the connection to
 * Klecx's admin API each time it's opened (one signed `GET /api/v1/admin/meta`).
 */
export default async function ConnectionPage() {
  const { admin } = await requirePermission("settings.manage");
  const actor = await actorFromSession(admin, await headers());
  const report = await checkKlecxConnection(actor);
  const healthy = Boolean(report.klecx && report.contract?.ok);

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <PageTitle
        title="Connection to Klecx"
        description="The backoffice reads and changes Klecx data only through Klecx's admin API, with a token signed for each request. This page makes one such call now."
        actions={
          <Link
            href="/admin/connection"
            prefetch={false}
            className="bg-card hover:bg-muted inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium"
          >
            Check again
          </Link>
        }
      />

      <section
        aria-labelledby="status-heading"
        className="mb-8 rounded-lg border p-4"
      >
        <h2
          id="status-heading"
          className="mb-3 flex items-center gap-2 font-medium"
        >
          Status
          {report.mode === null ? (
            <StatusPill tone="warn">Not configured</StatusPill>
          ) : healthy ? (
            <StatusPill tone="good">Connected</StatusPill>
          ) : report.klecx ? (
            <StatusPill tone="bad">Contract check failed</StatusPill>
          ) : (
            <StatusPill tone="bad">Not reachable</StatusPill>
          )}
        </h2>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
          <dt className="text-muted-foreground">Klecx address</dt>
          <dd className="break-all">
            {report.mode === "fake"
              ? "In-process fake Klecx (KLECX_FAKE)"
              : (report.apiUrl ?? "—")}
          </dd>
          <dt className="text-muted-foreground">Audience</dt>
          <dd>{report.audience ?? "—"}</dd>
          <dt className="text-muted-foreground">Signing key id</dt>
          <dd className="break-all">{report.keyId ?? "—"}</dd>
          <dt className="text-muted-foreground">Klecx says it is</dt>
          <dd>{report.klecx?.environment ?? "—"}</dd>
          <dt className="text-muted-foreground">Klecx version</dt>
          <dd className="font-mono break-all">
            {report.klecx
              ? (report.klecx.version ?? "unknown (no commit reported)")
              : "—"}
          </dd>
          <dt className="text-muted-foreground">Latency</dt>
          <dd>
            {report.klecx
              ? `${report.klecx.latencyMs} ms${report.klecx.attempts > 1 ? " (answered on the second try)" : ""}`
              : "—"}
          </dd>
          <dt className="text-muted-foreground">Checked</dt>
          <dd>{formatUtc(report.checkedAt)}</dd>
        </dl>
      </section>

      {report.mode === null ? (
        <section className="mb-8 rounded-lg border p-4 text-sm">
          <h2 className="mb-2 font-medium">How to connect</h2>
          <p className="text-muted-foreground">
            Set <code>KLECX_API_URL</code>, <code>KLECX_AUDIENCE</code>,{" "}
            <code>BACKOFFICE_SIGNING_KEY</code> and{" "}
            <code>BACKOFFICE_KEY_ID</code> in this environment&apos;s settings,
            and the matching public key in Klecx&apos;s{" "}
            <code>BACKOFFICE_PUBLIC_KEYS</code> (see README.md,
            &ldquo;Connecting to Klecx&rdquo;). Then redeploy.
          </p>
        </section>
      ) : null}

      {report.error ? (
        <section
          role="alert"
          className="border-danger/40 mb-8 rounded-lg border p-4 text-sm"
        >
          <h2 className="mb-2 font-medium">The call failed</h2>
          <p>{report.error.message}</p>
          <dl className="text-muted-foreground mt-2 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-[12rem_1fr]">
            <dt>Code</dt>
            <dd className="font-mono">
              {report.error.code}
              {report.error.status !== null
                ? ` (HTTP ${report.error.status})`
                : ""}
            </dd>
            <dt>Backoffice request id</dt>
            <dd className="font-mono break-all">{report.error.requestId}</dd>
            {report.error.klecxRequestId &&
            report.error.klecxRequestId !== report.error.requestId ? (
              <>
                <dt>Klecx request id</dt>
                <dd className="font-mono break-all">
                  {report.error.klecxRequestId}
                </dd>
              </>
            ) : null}
          </dl>
          {report.error.code === "admin_token_invalid" ? (
            <p className="text-muted-foreground mt-2">
              Klecx refused the token. Usual causes: Klecx&apos;s{" "}
              <code>BACKOFFICE_PUBLIC_KEYS</code> doesn&apos;t hold this key id,
              its <code>BACKOFFICE_AUDIENCE</code> differs from the audience
              above, or the two clocks are more than 30 s apart. Klecx&apos;s
              logs say which (&ldquo;admin token refused&rdquo;).
            </p>
          ) : null}
        </section>
      ) : null}

      {report.contract ? (
        <section
          aria-labelledby="contract-heading"
          className="rounded-lg border p-4 text-sm"
        >
          <h2
            id="contract-heading"
            className="mb-2 flex items-center gap-2 font-medium"
          >
            Contract check
            {report.contract.ok ? (
              <StatusPill tone="good">Passed</StatusPill>
            ) : (
              <StatusPill tone="bad">Failed</StatusPill>
            )}
          </h2>
          <p className="text-muted-foreground mb-3">
            Every permission Klecx uses is in the backoffice catalog, every
            Klecx route the backoffice calls exists with the same permission,
            and Klecx is the environment this backoffice manages.
          </p>
          {report.contract.problems.length > 0 ? (
            <ul className="list-disc space-y-1 ps-5">
              {report.contract.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
          {report.contract.notYetInKlecx.length > 0 ? (
            <p className="text-muted-foreground mt-3">
              In the catalog but not yet known to Klecx (fine until a Klecx
              route needs them): {report.contract.notYetInKlecx.join(", ")}.
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
