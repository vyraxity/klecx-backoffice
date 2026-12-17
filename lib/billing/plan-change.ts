import { PLAN_CHANGE_MAX_ADJUST, type BillingInterval, type PaidPlan } from "@/lib/schemas/klecx/subscriptions";

/**
 * Step 5.1 — the change-plan dialog's preview, computed in the browser from
 * Klecx's subscription answer. It repeats only what Klecx will do with the
 * numbers it sent (`changeSubscriptionPlanBySupport()` and `adjust()` there),
 * to show the effect before the button is pressed; Klecx decides.
 */

const ORDER = ["FREE", "LITE", "STANDARD", "PRO"];

/** Like Klecx's `planChangeKind()`, but every non-upgrade is allowed here (support may move people down). */
export function planChangeKind(
  current: { plan: string; interval: BillingInterval },
  target: { plan: PaidPlan; interval: BillingInterval }
): "same" | "upgrade" | "downgrade" {
  if (current.plan === target.plan && current.interval === target.interval) return "same";
  if (current.interval === "year" && target.interval === "month") return "downgrade";
  if (ORDER.indexOf(target.plan) > ORDER.indexOf(current.plan)) return "upgrade";
  if (target.plan === current.plan && current.interval === "month" && target.interval === "year") return "upgrade";
  return "downgrade";
}

export type CreditsChoice = "none" | "set_to_plan" | { adjust: number };

export type CreditsPreview =
  | { ok: true; delta: number; planBalance: number; topupBalance: number }
  | { ok: false; message: string };

/**
 * The balances after the change. `set_to_plan`: the plan balance becomes the
 * new plan's allowance. `{ adjust: n }`: n > 0 adds plan credits; n < 0 takes
 * plan credits first, then top-up credits (Klecx's `adjust()`).
 */
export function previewCredits(
  balance: { planBalance: number; topupBalance: number },
  targetAllowance: number,
  choice: CreditsChoice
): CreditsPreview {
  if (choice === "none") return { ok: true, delta: 0, ...balance };
  if (choice === "set_to_plan") {
    return { ok: true, delta: targetAllowance - balance.planBalance, planBalance: targetAllowance, topupBalance: balance.topupBalance };
  }
  const n = choice.adjust;
  if (!Number.isInteger(n) || n === 0 || Math.abs(n) > PLAN_CHANGE_MAX_ADJUST) {
    return { ok: false, message: `Enter a whole number from 1 to ${PLAN_CHANGE_MAX_ADJUST.toLocaleString("en-US")} (or a negative one).` };
  }
  if (n > 0) return { ok: true, delta: n, planBalance: balance.planBalance + n, topupBalance: balance.topupBalance };
  const needed = -n;
  if (balance.planBalance + balance.topupBalance < needed) {
    return { ok: false, message: "That removes more credits than the person has." };
  }
  const fromPlan = Math.min(balance.planBalance, needed);
  return {
    ok: true,
    delta: n,
    planBalance: balance.planBalance - fromPlan,
    topupBalance: balance.topupBalance - (needed - fromPlan),
  };
}
