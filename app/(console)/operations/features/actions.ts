"use server";

import { revalidatePath } from "next/cache";
import { runAdminAction } from "@/server/authz/actions";
import {
  setFeatureSwitch,
  type SetFeatureSwitchInput,
} from "@/server/services/features";

/**
 * Operations → Feature switches actions (Step 6.1). `setFeatureSwitch()` checks
 * `features.manage`, step-up and typed confirmation for pausing `ai` / `signups`,
 * sends the idempotency key to Klecx, and audits in both apps.
 */
export async function setFeatureSwitchAction(input: SetFeatureSwitchInput) {
  return runAdminAction(async (actor) => {
    const updated = await setFeatureSwitch(actor, input);
    // Refresh the switches page and the console layout's top-bar banner.
    revalidatePath("/", "layout");
    return updated;
  });
}
