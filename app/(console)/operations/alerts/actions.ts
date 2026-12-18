"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  runAlertAction,
  runAlertChecksNow,
  sendTestError,
  updateAlertThresholds,
  type AlertActionRequest,
} from "@/server/services/alerts";

/**
 * Step 6.3: Operations → Alerts. The services check `alerts.manage`, the
 * reason and the ids; Klecx checks again.
 */
export async function alertAction(req: AlertActionRequest) {
  return runAdminAction((actor) => runAlertAction(actor, req));
}

export async function alertToolAction(req: { kind: "run" | "test_error"; reason: string }) {
  return runAdminAction((actor) => (req.kind === "run" ? runAlertChecksNow(actor, req.reason) : sendTestError(actor, req.reason)));
}

export async function saveAlertThresholdsAction(req: { values: Record<string, number>; reason: string; idempotencyKey?: string }) {
  return runAdminAction((actor) => updateAlertThresholds(actor, req));
}
