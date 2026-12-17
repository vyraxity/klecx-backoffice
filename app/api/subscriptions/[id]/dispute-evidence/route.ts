import { NextResponse } from "next/server";
import { AdminAuthError } from "@/server/auth/session";
import { requirePermissionForApi, Refused } from "@/server/authz/permissions";
import { KlecxError } from "@/server/klecx/client";
import { getDisputeEvidence } from "@/server/services/subscriptions";
import { buildDisputeEvidenceZip } from "@/lib/billing/dispute-evidence-pack";

/**
 * Step 5.4: download a dispute evidence pack ZIP for a subscription
 * (`billing.read`). Calls Klecx's `/api/v1/admin/subscriptions/:id/dispute-evidence`,
 * zips the allow-listed JSON + CSVs, and audits the download in both apps.
 * Sign-in IP addresses are included only while this admin holds an approved,
 * unexpired IP reveal for that person.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let actor;
  try {
    actor = await requirePermissionForApi(request.headers, "billing.read");
  } catch (err) {
    if (err instanceof AdminAuthError)
      return NextResponse.json({ error: err.code }, { status: err.status });
    throw err;
  }

  const subscriptionId = decodeURIComponent((await params).id);
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId") ?? undefined;
  const paymentId = url.searchParams.get("paymentId") ?? undefined;

  try {
    const evidence = await getDisputeEvidence(actor, subscriptionId, {
      userId,
      paymentId,
    });
    const zip = buildDisputeEvidenceZip(evidence);
    const date = evidence.generatedAt.slice(0, 10);
    const safeId = evidence.subscription.id.replace(/[^A-Za-z0-9_-]/g, "");
    return new NextResponse(Buffer.from(zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="dispute-evidence-${safeId}-${date}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof Refused) {
      const status =
        err.code === "not_found" ? 404 : err.code === "invalid" ? 400 : 403;
      return NextResponse.json(
        { error: { code: err.code, message: err.message } },
        { status }
      );
    }
    if (err instanceof KlecxError) {
      const status = err.status && err.status >= 400 ? err.status : 502;
      return NextResponse.json(
        {
          error: {
            code: err.code,
            message: err.message,
            requestId: err.requestId,
          },
        },
        { status }
      );
    }
    throw err;
  }
}
