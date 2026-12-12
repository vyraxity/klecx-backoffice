import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/server/cron";
import { requestIdFrom } from "@/server/authz/permissions";
import { runErasedNotesJob } from "@/server/jobs/erased-notes";

/** Daily: delete the notes about accounts Klecx has erased (Step 4.4). Vercel Cron, `CRON_SECRET`. Answers counts and codes only. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request.headers))
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result = await runErasedNotesJob({ requestId: requestIdFrom(request.headers) });
  return NextResponse.json(result, { status: result.status === "failed" ? 502 : 200 });
}
