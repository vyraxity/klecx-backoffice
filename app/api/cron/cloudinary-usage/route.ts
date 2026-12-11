import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/server/cron";
import { requestIdFrom } from "@/server/authz/permissions";
import { runCloudinaryUsageJob } from "@/server/jobs/cloudinary-usage";

/** Daily Cloudinary usage → the month's storage estimate (Step 3.4). Vercel Cron, `CRON_SECRET`. Answers counts and codes only. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request.headers))
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result = await runCloudinaryUsageJob({
    requestId: requestIdFrom(request.headers),
  });
  return NextResponse.json(result, {
    status: result.status === "failed" ? 502 : 200,
  });
}
