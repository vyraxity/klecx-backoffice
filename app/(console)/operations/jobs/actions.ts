"use server";

import { revalidatePath } from "next/cache";
import { runAdminAction } from "@/server/authz/actions";
import { runJobNow, type RunJobRequest } from "@/server/services/jobs";

/**
 * Step 6.4: Operations → Jobs, "Run now". `runJobNow()` checks `jobs.run`,
 * the reason and, for jobs that erase data, step-up and the typed job name;
 * Klecx checks again.
 */
export async function runJobAction(req: RunJobRequest) {
  return runAdminAction(async (actor) => {
    const result = await runJobNow(actor, req);
    revalidatePath("/operations/jobs", "layout");
    return result;
  });
}
