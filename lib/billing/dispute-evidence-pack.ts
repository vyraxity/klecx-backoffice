import { csvCell } from "@/lib/format/csv";
import { buildZip } from "@/lib/format/zip";
import type { KlecxDisputeEvidence } from "@/lib/schemas/klecx/subscriptions";

/**
 * Step 5.4 — Builds the downloadable dispute evidence ZIP for Creem from
 * Klecx's allow-listed JSON response (`ADMIN_CONSOLE.md` §2).
 *
 * No user content (prompts, answers, titles) is ever present; IP addresses
 * appear in `sign-ins.csv` only when `evidence.ipsIncluded` is true.
 */
export function buildDisputeEvidenceZip(evidence: KlecxDisputeEvidence): Uint8Array {
  const readmeLines = [
    "Klecx Dispute Evidence Pack",
    "===========================",
    `Generated at (UTC):      ${evidence.generatedAt}`,
    "",
    "Account & Subscription",
    "----------------------",
    `Klecx user ID:           ${evidence.account.userId}`,
    `Email:                   ${evidence.account.email}${evidence.account.emailMasked ? " (masked)" : ""}`,
    `Email verified:          ${evidence.account.emailVerified ? "yes" : "no"}`,
    `Account created (UTC):   ${evidence.account.createdAt}`,
    `Subscription ID:         ${evidence.subscription.id}`,
    `Plan / Interval:         ${evidence.subscription.plan} / ${evidence.subscription.interval}`,
    `Status:                  ${evidence.subscription.status}`,
    `Creem customer ID:       ${evidence.subscription.providerCustomerId ?? "—"}`,
    `Creem subscription ID:   ${evidence.subscription.providerSubscriptionId ?? "—"}`,
    "",
    "Disputed Payment & Period",
    "-------------------------",
    `Payment ID:              ${evidence.payment.paymentId ?? "—"}`,
    `Creem transaction ID:    ${evidence.payment.transactionId ?? "—"}`,
    `Paid at (UTC):           ${evidence.payment.paidAt ?? "—"}`,
    `Credits granted:         ${evidence.payment.creditsGranted ?? "—"}`,
    `Period covered (UTC):    ${evidence.payment.periodStart} to ${evidence.payment.periodEnd}`,
    "",
    "Terms & Consent to Immediate Start",
    "----------------------------------",
    `Terms of Service version: ${evidence.terms.version}`,
    `Refund policy path:       ${evidence.terms.refundPolicyPath}`,
    `Consents recorded:        ${evidence.consents.length}`,
    ...evidence.consents.map(
      (c) =>
        `  - ${c.createdAt} | ${c.kind} | ${c.plan}/${c.interval} | version ${c.version}${c.checkoutId ? ` | checkout ${c.checkoutId}` : ""}`
    ),
    "",
    "Refund Policy Check",
    "-------------------",
    `Eligible under policy:   ${evidence.refundEligibility.eligible ? "yes" : "no"}`,
    `Rule:                    ${evidence.refundEligibility.rule ?? "—"}`,
    `Credits used (%):        ${evidence.refundEligibility.creditsUsedPct ?? "—"}`,
    `Days since payment:      ${evidence.refundEligibility.daysSincePayment ?? "—"}`,
    `Payment number:          ${evidence.refundEligibility.paymentNumber}`,
    `Previous refunds:        ${evidence.refundEligibility.previousRefunds}`,
    "",
    "Usage Summary (dates, credits, kinds and counts only; no user content)",
    "----------------------------------------------------------------------",
    `Total AI calls:          ${evidence.usage.totalCalls}`,
    `Total credits charged:   ${evidence.usage.totalCreditsCharged}`,
    `Billing events included: ${evidence.billingEvents.length}`,
    `Credit ledger rows:      ${evidence.creditLedger.length}${evidence.creditLedgerTruncated ? " (truncated at 2,000)" : ""}`,
    `Sign-in sessions:        ${evidence.signIns.length}`,
    `IP addresses included:   ${evidence.ipsIncluded ? `yes (approval ${evidence.ipRevealApprovalId})` : "no (requires approved IP reveal)"}`,
    "",
    "Files in this archive",
    "---------------------",
    "- README.txt          : This summary",
    "- evidence.json       : Full structured evidence pack",
    "- billing-events.json : Payment & subscription webhook events",
    "- credit-ledger.csv   : Credit ledger entries for the payment period",
    "- usage-summary.json  : Aggregated AI calls by kind/day and activity counts",
    "- sign-ins.csv        : Session sign-in dates (IPs only with approved reveal)",
  ];

  const ledgerCsv = [
    [
      "created_at",
      "id",
      "type",
      "plan_delta",
      "topup_delta",
      "plan_after",
      "topup_after",
      "generation_id",
      "reason",
      "estimated",
    ]
      .map(csvCell)
      .join(","),
    ...evidence.creditLedger.map((r) =>
      [
        csvCell(r.createdAt),
        csvCell(r.id),
        csvCell(r.type),
        String(r.planDelta),
        String(r.topupDelta),
        String(r.planAfter),
        String(r.topupAfter),
        csvCell(r.generationId ?? ""),
        csvCell(r.reason ?? ""),
        csvCell(r.estimated ? "yes" : "no"),
      ].join(",")
    ),
  ].join("\n");

  const signInsHeader = [
    "created_at",
    "last_active_at",
    "expires_at",
    "active",
    "device_label",
    "country",
    "client",
    ...(evidence.ipsIncluded ? ["ip_address"] : []),
  ];
  const signInsCsv = [
    signInsHeader.map(csvCell).join(","),
    ...evidence.signIns.map((s) =>
      [
        csvCell(s.createdAt),
        csvCell(s.lastActiveAt),
        csvCell(s.expiresAt),
        csvCell(s.active ? "yes" : "no"),
        csvCell(s.deviceLabel ?? ""),
        csvCell(s.country ?? ""),
        csvCell(s.client ?? ""),
        ...(evidence.ipsIncluded ? [csvCell(s.ipAddress ?? "")] : []),
      ].join(",")
    ),
  ].join("\n");

  return buildZip(
    [
      { name: "README.txt", data: `${readmeLines.join("\n")}\n` },
      { name: "evidence.json", data: `${JSON.stringify(evidence, null, 2)}\n` },
      {
        name: "billing-events.json",
        data: `${JSON.stringify(evidence.billingEvents, null, 2)}\n`,
      },
      { name: "credit-ledger.csv", data: `${ledgerCsv}\n` },
      {
        name: "usage-summary.json",
        data: `${JSON.stringify(evidence.usage, null, 2)}\n`,
      },
      { name: "sign-ins.csv", data: `${signInsCsv}\n` },
    ],
    new Date(evidence.generatedAt)
  );
}
