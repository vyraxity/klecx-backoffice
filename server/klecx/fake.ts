import "server-only";
import { randomUUID } from "node:crypto";
import { jwtVerify } from "jose";
import { z } from "zod";
import { getKlecxConfig } from "@/server/klecx/config";
import {
  bodyHash,
  TOKEN_ISSUER,
  TOKEN_LIFETIME_S,
  TOKEN_SCHEME,
} from "@/server/klecx/token";
import { patternToRegExp } from "@/lib/klecx/routes";
import { klecxMetaSchema, type KlecxMeta } from "@/lib/schemas/klecx/meta";
import type {
  KlecxFeatureHistoryEntry,
  KlecxFeatureState,
} from "@/lib/schemas/klecx/features";
import {
  klecxCostBreakdownBySchema,
  klecxCostGroupBySchema,
  type KlecxCostBreakdown,
  type KlecxCostSummary,
  type KlecxCostTimeseries,
  type KlecxCostUnitEconomics,
  type KlecxTopAccounts,
  type KlecxUsageSnapshot,
  type KlecxUserCosts,
} from "@/lib/schemas/klecx/costs";
import {
  buildFakeCostBreakdown,
  buildFakeCostSummary,
  buildFakeCostTimeseries,
  buildFakeTopAccounts,
  buildFakeUnitEconomics,
  buildFakeUsageSnapshot,
  buildFakeUserCosts,
  resolveFakeRange,
} from "@/server/klecx/fake-costs";
import type {
  KlecxAuditEntry,
  KlecxSignInIps,
  KlecxUserDetail,
  KlecxUserSearchResult,
} from "@/lib/schemas/klecx/users";
import recorded from "@/lib/klecx/recorded-meta.json";
import {
  TICKET_STATUSES,
  type KlecxSupportTicket,
  type TicketStatus,
} from "@/lib/schemas/klecx/support";
import type { KlecxDataExport } from "@/lib/schemas/klecx/deletions";
import type { KlecxBlockedDomain } from "@/lib/schemas/klecx/blocked-domains";
import { normalizeBlockedDomain } from "@/lib/people/blocked-domains";
import type { KlecxRefundApproval } from "@/lib/schemas/klecx/subscriptions";
import {
  fakeCreditRoutes,
  fakeCreditsOf,
  resetFakeCredits,
  setFakeCredits,
} from "@/server/klecx/fake-credits";
import {
  addFakeBillingEvent,
  addFakeCheckout,
  fakeBillingEvent,
  fakeBillingEventRoutes,
  resetFakeBillingEvents,
  type FakeBillingEvent,
  type FakeCheckout,
} from "@/server/klecx/fake-billing-events";
import {
  fakeAiBudget,
  fakeMonitoringRoutes,
  fakeMonitoringThresholds,
  resetFakeMonitoring,
  setFakeAiBudget,
} from "@/server/klecx/fake-monitoring";
import {
  addFakeSpeechCacheEntry,
  fakeSpeechCacheEntry,
  fakeSpeechCacheRoutes,
  resetFakeSpeechCache,
  type FakeSpeechCacheEntry,
} from "@/server/klecx/fake-speech-cache";
import {
  addFakeLimitHit,
  clearFakeLimitHits,
  fakeMetricsRoutes,
  resetFakeMetrics,
  setFakeMetricsOverride,
  type FakeLimitHitRow,
} from "@/server/klecx/fake-metrics";
import type { KlecxMetrics, LimitKind } from "@/lib/schemas/klecx/metrics";
import { addFakeAlert, fakeAlert, fakeAlertRoutes, resetFakeAlerts, type FakeAlert } from "@/server/klecx/fake-alerts";
import {
  fakeJobRoutes,
  fakeJobRuns,
  resetFakeJobs,
  setFakeJobLease,
  setFakeJobRuns,
} from "@/server/klecx/fake-jobs";

/**
 * An in-process fake of Klecx's admin API (Step 2.2), for tests and local
 * Playwright runs (`KLECX_FAKE=true`; `server/env.ts` refuses it on preview and
 * production). It checks tokens the way Klecx does (`server/http/admin-token.ts`
 * there: signature, issuer, audience, lifetime, `htm`/`htu`/`bh`, single-use
 * `jti`, the route's permission) and answers in Klecx's shapes, so the client
 * is tested against the real contract.
 *
 * Routes: everything in the recorded `meta` exists (same permissions). A route
 * has behaviour when `FAKE_ROUTES` has a handler for it; the others answer 501
 * `not_in_fake`. `fakeKlecx` lets tests make the next answers fail, hang or
 * carry another `meta`.
 *
 * **Adding a route** (a later step that calls a new Klecx route): add its data
 * to `FakeState` / `freshState()` if it keeps any, and a handler to
 * `FAKE_ROUTES` under `"<METHOD> <pattern as in meta>"`. A handler gets the
 * path parameters, the parsed JSON body and the verified claims, and returns
 * `ok(data)` or `fail(status, code, message)`. If Klecx's `meta` doesn't list
 * the route yet, re-record `lib/klecx/recorded-meta.json` first.
 */

const FEATURE_KEYS = [
  "ai",
  "webSearch",
  "voiceInput",
  "naturalVoices",
  "documentReview",
  "collaboration",
  "signups",
  "checkout",
  "imageGeneration",
] as const;

/** Like Klecx: off until an admin turns it on (`DEFAULT_OFF_FEATURES`). */
const DEFAULT_OFF_FEATURE_KEYS: readonly string[] = ["imageGeneration"];

function initialFeatureState(key: string): KlecxFeatureState {
  const defaultEnabled = !DEFAULT_OFF_FEATURE_KEYS.includes(key);
  return {
    key,
    enabled: defaultEnabled,
    defaultEnabled,
    disabledByEnv: false,
    paused: null,
    turnedOn: null,
  };
}

type RecordedRequest = {
  method: string;
  path: string;
  idempotencyKey: string | null;
  requestId: string | null;
  /** The verified token's claims (null if refused). */
  claims: Record<string, unknown> | null;
  status: number;
  /** Step 6.4: the raw JSON body sent ("" for none). */
  rawBody: string;
};

export type FakeCostOverrides = {
  summary?: KlecxCostSummary | null;
  timeseries?: KlecxCostTimeseries | null;
  breakdown?: KlecxCostBreakdown | null;
  unitEconomics?: KlecxCostUnitEconomics | null;
  topAccounts?: KlecxTopAccounts | null;
  userCosts?: KlecxUserCosts | null;
  usageSnapshot?: KlecxUsageSnapshot | null;
};

/** A Klecx person in the fake (Step 4.1): the full (pii) account page, history and sessions. */
export type FakeUser = {
  detail: KlecxUserDetail;
  /** Newest first. */
  audit: KlecxAuditEntry[];
  sessions: KlecxSignInIps["items"];
};

/** The fake's data, per route family. Reset by `fakeKlecx.reset()`. */
type FakeState = {
  features: Map<string, KlecxFeatureState>;
  users: Map<string, FakeUser>;
  featureHistory: KlecxFeatureHistoryEntry[];
  jtis: Map<string, number>;
  failures: { status: number; code: string; message: string }[];
  hangs: number;
  meta: KlecxMeta | null;
  costOverrides: FakeCostOverrides;
  requests: RecordedRequest[];
  /** Step 3.4: a month's cost summary numbers (yyyy-mm → fields of `current`), zero otherwise. */
  costMonths: Map<string, Partial<FakeCostPeriod>>;
  /** Step 3.4: stored bytes captured per day (yyyy-mm-dd). */
  storedBytes: Map<string, number>;
  /** Step 4.4: data exports per person, and whether one extra is allowed. */
  exports: Map<string, { exports: KlecxDataExport[]; extraAllowed: boolean }>;
  /** Step 4.4: the last failed erase per person (code, time). */
  deletionErrors: Map<string, { code: string; at: string }>;
  /** Step 4.5: support tickets, by id. */
  tickets: Map<string, FakeTicket>;
  /** Step 4.7: admin-blocked sign-up email domains, by normalized domain. */
  blockedDomains: Map<string, KlecxBlockedDomain>;
  /** Step 4.6: collaborator-limit grace periods, by ownerId. */
  memberLimitGraces: Map<string, FakeMemberLimitGrace>;
  /** Step 5.1: subscriptions, by our subscription id. */
  subscriptions: Map<string, FakeSubscription>;
  /** Step 5.5: billing drifts, by id. */
  billingDrifts: Map<string, FakeBillingDrift>;
};

/** Step 4.6: a collaborator-limit grace period in the fake. */
export type FakeMemberLimitGrace = {
  id: string;
  ownerId: string;
  ownerName: string | null;
  ownerEmail: string;
  plan: "FREE" | "LITE" | "STANDARD" | "PRO";
  collaborators: number;
  limit: number;
  currentLimit: number;
  suspendedMembersCount: number;
  graceEndsAt: string;
  enforcedAt: string | null;
  createdAt: string;
};

/** Step 5.1: a subscription as Klecx stores it, plus what the fake needs for its answers. */
export type FakeSubscription = {
  id: string;
  userId: string;
  plan: string;
  interval: "month" | "year";
  status: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  providerCustomerId: string | null;
  providerSubscriptionId: string | null;
  lastEventAt: string | null;
  createdAt: string;
  updatedAt: string;
  disputedAt: string | null;
  refund: {
    eligible: boolean;
    rule: "first_purchase_14d" | "renewal_7d" | "error" | null;
    creditsUsedPct: number | null;
    daysSincePayment: number | null;
    paymentNumber: number;
    previousRefunds: number;
    paidAt: string | null;
  };
  refundApprovals: KlecxRefundApproval[];
};

/** Step 5.5: a billing drift as Klecx stores it (`billing_drifts`). */
export type FakeBillingDrift = {
  id: string;
  subscriptionId: string;
  userId: string;
  providerSubscriptionId: string;
  reasons: string[];
  local: {
    status: string;
    plan: string;
    interval: "month" | "year";
    cancelAtPeriodEnd: boolean;
    currentPeriodEnd: string | null;
  };
  /** What Creem says (null status = Creem has no such subscription). */
  provider: {
    status: string | null;
    plan: string | null;
    interval: "month" | "year" | null;
    currentPeriodEnd: string | null;
  };
  detectedAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  resolution: "cleared" | "resynced" | "dismissed" | null;
  resolvedByAdminId: string | null;
  resolveReason: string | null;
};

/** Step 4.5: a support ticket as Klecx stores it (the detail's own fields). */
export type FakeTicket = {
  id: string;
  topic: string;
  status: TicketStatus;
  createdAt: string;
  userId: string | null;
  email: string;
  message: string;
  diagnostics: KlecxSupportTicket["diagnostics"];
  screenshots: KlecxSupportTicket["screenshots"];
  refund: KlecxSupportTicket["refund"];
};

/** The numeric fields of Klecx's `/costs/summary` period (Step 3.2). */
export type FakeCostPeriod = {
  calls: number;
  failedCalls: number;
  searches: number;
  searchQueries: number;
  providerCostMicroUsd: number;
  creditsCharged: number;
  listValueMicroUsd: number;
  realizedValueMicroUsd: number;
  grossRevenueMicroUsd: number;
  taxMicroUsd: number;
  refundsMicroUsd: number;
  providerFeeMicroUsd: number | null;
  paymentCount: number;
  refundCount: number;
  disputeCount: number;
  breakageMicroUsd: number;
};

function demoMemberLimitGraces(): FakeMemberLimitGrace[] {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  return [
    {
      id: "mlg_demo_active",
      ownerId: DEMO_USER_ID,
      ownerName: "Demo Person",
      ownerEmail: "demo.person@example.com",
      plan: "STANDARD",
      collaborators: 3,
      limit: 1,
      currentLimit: 1,
      suspendedMembersCount: 0,
      graceEndsAt: new Date(now + 6 * day).toISOString(),
      enforcedAt: null,
      createdAt: new Date(now - 8 * day).toISOString(),
    },
  ];
}

function freshState(): FakeState {
  return {
    features: new Map(
      FEATURE_KEYS.map((key) => [key, initialFeatureState(key)])
    ),
    users: new Map([
      [DEMO_USER_ID, demoUser()],
      [DEMO_DELETED_USER_ID, demoDeletedUser()],
      [DEMO_DISPUTED_USER_ID, demoDisputedUser()],
    ]),
    featureHistory: [],
    jtis: new Map(),
    failures: [],
    hangs: 0,
    meta: null,
    costOverrides: {},
    requests: [],
    costMonths: new Map(),
    storedBytes: new Map(),
    tickets: new Map(demoTickets().map((t) => [t.id, t])),
    memberLimitGraces: new Map(
      demoMemberLimitGraces().map((g) => [g.ownerId, g])
    ),
    subscriptions: new Map(demoSubscriptions().map((x) => [x.id, x])),
    billingDrifts: new Map(demoBillingDrifts().map((d) => [d.id, d])),
    exports: new Map([[DEMO_USER_ID, demoExports()]]),
    deletionErrors: new Map(),
    blockedDomains: new Map([
      [
        "spam-demo.invalid",
        {
          domain: "spam-demo.invalid",
          reason: "Demo throwaway inbox domain",
          addedByAdminId: null,
          createdAt: new Date(Date.now() - 86_400_000).toISOString(),
        },
      ],
    ]),
  };
}

/** Subset of Klecx's built-in `DISPOSABLE_EMAIL_DOMAINS` for tests and local walkthroughs. */
const FAKE_BUILT_IN_BLOCKED_DOMAINS = [
  "10minutemail.com",
  "guerrillamail.com",
  "mailinator.com",
  "tempmail.com",
  "yopmail.com",
] as const;

/** A grey placeholder image (the fake can't sign Cloudinary links; `data:` is allowed by the CSP). */
const FAKE_SCREENSHOT =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="100%" height="100%" fill="#d4d4d8"/><text x="50%" y="50%" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#3f3f46">Screenshot (fake Klecx)</text></svg>'
  );

/** Step 4.5: the demo person's support requests (local walkthroughs). */
function demoTickets(): FakeTicket[] {
  const at = (hoursAgo: number) =>
    new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
  return [
    {
      id: "tkt_demo_billing",
      topic: "billing",
      status: "OPEN",
      createdAt: at(30),
      userId: DEMO_USER_ID,
      email: "demo.person@example.com",
      message:
        "I was charged twice for my Standard plan this month. Could you refund the second payment?",
      diagnostics: {
        appVersion: "1.0.0",
        build: "demo",
        clientTimestamp: at(30),
        userAgent: "Mozilla/5.0 (Macintosh) Chrome/131",
        language: "en-GB",
        screen: "1440x900",
        timeZone: "Africa/Lagos",
        hasActiveSession: true,
      },
      screenshots: [
        {
          id: "shot_demo_1",
          mime: "image/png",
          bytes: 182_000,
          width: 1280,
          height: 800,
          url: FAKE_SCREENSHOT,
        },
      ],
      refund: {
        eligible: true,
        rule: "renewal_7d",
        creditsUsedPct: 0,
        daysSincePayment: 2,
        paymentNumber: 3,
        previousRefunds: 0,
        paidAt: at(48),
      },
    },
    {
      id: "tkt_demo_bug",
      topic: "bug",
      status: "IN_PROGRESS",
      createdAt: at(5),
      userId: DEMO_USER_ID,
      email: "demo.person@example.com",
      message: "Read aloud stops after the first paragraph on my phone.",
      diagnostics: null,
      screenshots: [],
      refund: null,
    },
    {
      id: "tkt_demo_signed_out",
      topic: "account",
      status: "OPEN",
      createdAt: at(72),
      userId: null,
      email: "locked.out@example.com",
      message: "I can't sign in any more: I lost access to my Google account.",
      diagnostics: null,
      screenshots: [],
      refund: null,
    },
  ];
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function fakeRange(query: URLSearchParams) {
  const from = query.get("from") ?? "";
  const to = query.get("to") ?? "";
  if (!DAY_RE.test(from) || !DAY_RE.test(to) || from > to) return null;
  const days =
    Math.round(
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        86_400_000
    ) + 1;
  return days > 366 ? null : { from, to, days };
}

/** The summary of a range: the fake keeps numbers per month and answers a month's range with them. */
function fakeCostPeriod(range: { from: string; to: string; days: number }) {
  const set =
    range.from.slice(0, 7) === range.to.slice(0, 7)
      ? (state.costMonths.get(range.from.slice(0, 7)) ?? {})
      : {};
  const p: FakeCostPeriod = {
    calls: 0,
    failedCalls: 0,
    searches: 0,
    searchQueries: 0,
    providerCostMicroUsd: 0,
    creditsCharged: 0,
    listValueMicroUsd: 0,
    realizedValueMicroUsd: 0,
    grossRevenueMicroUsd: 0,
    taxMicroUsd: 0,
    refundsMicroUsd: 0,
    providerFeeMicroUsd: null,
    paymentCount: 0,
    refundCount: 0,
    disputeCount: 0,
    breakageMicroUsd: 0,
    ...set,
  };
  const net = p.grossRevenueMicroUsd - p.refundsMicroUsd;
  const margin = p.realizedValueMicroUsd - p.providerCostMicroUsd;
  return {
    ...range,
    ...p,
    inputTokens: 0,
    outputTokens: 0,
    thoughtTokens: 0,
    audioInputTokens: 0,
    audioSeconds: 0,
    images: 0,
    marginMicroUsd: margin,
    marginPct: null,
    listMarginMicroUsd: p.listValueMicroUsd - p.providerCostMicroUsd,
    listMarginPct: null,
    netRevenueBeforeFeesMicroUsd: net,
  };
}

/**
 * A demo person, so the person page can be opened when running locally with
 * `KLECX_FAKE=true`: search for `demo.person@example.com` or open
 * `/people/usr_demo`.
 */
export const DEMO_USER_ID = "usr_demo";

/** Step 4.4: a deleted demo person, for People → Deletions in local walkthroughs. */
export const DEMO_DELETED_USER_ID = "usr_demo_deleted";

function demoDeletedUser(): FakeUser {
  const now = Date.now();
  const detail = defaultUserDetail(DEMO_DELETED_USER_ID);
  return {
    detail: {
      ...detail,
      profile: {
        name: "Left Recently",
        email: "left.recently@example.com",
        emailMasked: false,
        username: "leftrecently",
      },
      state: {
        ...detail.state,
        deletedAt: new Date(now - 3 * 86_400_000).toISOString(),
        deletion: {
          requestedAt: new Date(now - 3 * 86_400_000).toISOString(),
          purgeAfter: new Date(now + 27 * 86_400_000).toISOString(),
          purgedAt: null,
        },
      },
    },
    audit: [],
    sessions: [],
  };
}

/** Step 4.4: the demo person's exports (one failed, one ready). */
function demoExports(): { exports: KlecxDataExport[]; extraAllowed: boolean } {
  const now = Date.now();
  const at = (h: number) => new Date(now - h * 3_600_000).toISOString();
  return {
    extraAllowed: false,
    exports: [
      {
        id: "exp_demo_ready",
        status: "READY",
        bytes: 4_812_334,
        filesIncluded: 12,
        filesSkipped: 1,
        errorCode: null,
        createdAt: at(5),
        finishedAt: at(4.9),
        expiresAt: at(-19),
      },
      {
        id: "exp_demo_failed",
        status: "FAILED",
        bytes: null,
        filesIncluded: 0,
        filesSkipped: 0,
        errorCode: "build_failed",
        createdAt: at(30),
        finishedAt: at(29.9),
        expiresAt: null,
      },
    ],
  };
}

/** Step 5.1: a person whose subscription is disputed (Billing → Disputes, local walkthroughs). */
export const DEMO_DISPUTED_USER_ID = "usr_demo_disputed";

/** Step 5.1: Klecx's `PLANS` allowances and collaborator limits, for the fake's answers. */
const FAKE_PLANS = [
  { key: "FREE", credits: 100, members: 0 },
  { key: "LITE", credits: 800, members: 0 },
  { key: "STANDARD", credits: 1800, members: 1 },
  { key: "PRO", credits: 3500, members: 3 },
];

function demoDisputedUser(): FakeUser {
  const detail = defaultUserDetail(DEMO_DISPUTED_USER_ID);
  return {
    detail: {
      ...detail,
      profile: {
        name: "Disputed Demo",
        email: "disputed.demo@example.com",
        emailMasked: false,
        username: "disputeddemo",
      },
      effectivePlan: "FREE",
      generationBlocked: true,
      credits: {
        planBalance: 0,
        topupBalance: 0,
        total: 0,
        allowancePlan: "FREE",
        allowanceKey: null,
      },
    },
    audit: [],
    sessions: [],
  };
}

/** Step 5.5: the demo subscription's renewal webhook was missed (Creem's period is a month later). */
function demoBillingDrifts(): FakeBillingDrift[] {
  const at = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString();
  return [
    {
      id: "drift_demo",
      subscriptionId: "subr_demo",
      userId: DEMO_USER_ID,
      providerSubscriptionId: "sub_demo_123",
      reasons: ["period_end"],
      local: {
        status: "ACTIVE",
        plan: "STANDARD",
        interval: "month",
        cancelAtPeriodEnd: false,
        currentPeriodEnd: at(-20),
      },
      provider: {
        status: "active",
        plan: "STANDARD",
        interval: "month",
        currentPeriodEnd: at(-50),
      },
      detectedAt: at(1),
      lastSeenAt: at(0),
      resolvedAt: null,
      resolution: null,
      resolvedByAdminId: null,
      resolveReason: null,
    },
  ];
}

/** Klecx's mapping of Creem's status to ours (`server/billing/drift.ts` there). */
const FAKE_PROVIDER_TO_LOCAL: Record<string, string> = {
  active: "ACTIVE",
  scheduled_cancel: "ACTIVE",
  trialing: "TRIALING",
  past_due: "PAST_DUE",
  unpaid: "PAST_DUE",
  paused: "PAUSED",
  canceled: "CANCELED",
  expired: "EXPIRED",
};

function fakeDriftCurrent(x: FakeSubscription | undefined) {
  return x
    ? {
        status: x.status,
        plan: x.plan,
        interval: x.interval,
        cancelAtPeriodEnd: x.cancelAtPeriodEnd,
        currentPeriodEnd: x.currentPeriodEnd,
        lastEventAt: x.lastEventAt,
      }
    : null;
}

function fakeDriftView(d: FakeBillingDrift) {
  const x = state.subscriptions.get(d.subscriptionId);
  return {
    ...d,
    current: fakeDriftCurrent(x),
    actions: {
      resync:
        d.resolvedAt === null &&
        x !== undefined &&
        x.providerSubscriptionId === d.providerSubscriptionId,
      dismiss: d.resolvedAt === null,
    },
  };
}

function demoSubscriptions(): FakeSubscription[] {
  const at = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString();
  const refund = {
    eligible: false,
    rule: null,
    creditsUsedPct: null,
    daysSincePayment: null,
    paymentNumber: 0,
    previousRefunds: 0,
    paidAt: null,
  };
  return [
    {
      id: "subr_demo",
      userId: DEMO_USER_ID,
      plan: "STANDARD",
      interval: "month",
      status: "ACTIVE",
      currentPeriodStart: at(10),
      currentPeriodEnd: at(-20),
      cancelAtPeriodEnd: false,
      providerCustomerId: "cust_demo_123",
      providerSubscriptionId: "sub_demo_123",
      lastEventAt: at(10),
      createdAt: at(70),
      updatedAt: at(10),
      disputedAt: null,
      refund: {
        eligible: true,
        rule: "renewal_7d",
        creditsUsedPct: 0,
        daysSincePayment: 2,
        paymentNumber: 3,
        previousRefunds: 0,
        paidAt: at(2),
      },
      refundApprovals: [],
    },
    {
      id: "subr_demo_disputed",
      userId: DEMO_DISPUTED_USER_ID,
      plan: "PRO",
      interval: "month",
      status: "DISPUTED",
      currentPeriodStart: at(12),
      currentPeriodEnd: at(-18),
      cancelAtPeriodEnd: false,
      providerCustomerId: "cust_demo_disp",
      providerSubscriptionId: "sub_demo_disp",
      lastEventAt: at(3),
      createdAt: at(40),
      updatedAt: at(3),
      disputedAt: at(3),
      refund: {
        ...refund,
        paymentNumber: 2,
        rule: "renewal_7d",
        daysSincePayment: 12,
        creditsUsedPct: 35,
        paidAt: at(12),
      },
      refundApprovals: [],
    },
  ];
}

/** Like Klecx's `resolveSubscriptionPlan()` (no past-due grace end: enough for the fake). */
function fakeEffectivePlan(x: FakeSubscription, now = Date.now()): string {
  const periodOver =
    x.currentPeriodEnd !== null && now >= Date.parse(x.currentPeriodEnd);
  switch (x.status) {
    case "ACTIVE":
    case "TRIALING":
      return x.cancelAtPeriodEnd && periodOver ? "FREE" : x.plan;
    case "PAST_DUE":
      return x.plan;
    case "CANCELED":
      return x.cancelAtPeriodEnd && x.currentPeriodEnd !== null && !periodOver
        ? x.plan
        : "FREE";
    default:
      return "FREE";
  }
}

const FAKE_CANCELLABLE = ["ACTIVE", "TRIALING", "PAST_DUE", "PAUSED"];

function fakeSubscriptionView(x: FakeSubscription) {
  const periodOver =
    x.currentPeriodEnd !== null && Date.now() >= Date.parse(x.currentPeriodEnd);
  const hasProvider = x.providerSubscriptionId !== null;
  return {
    id: x.id,
    userId: x.userId,
    plan: x.plan,
    interval: x.interval,
    status: x.status,
    currentPeriodStart: x.currentPeriodStart,
    currentPeriodEnd: x.currentPeriodEnd,
    cancelAtPeriodEnd: x.cancelAtPeriodEnd,
    providerCustomerId: x.providerCustomerId,
    providerSubscriptionId: x.providerSubscriptionId,
    lastEventAt: x.lastEventAt,
    createdAt: x.createdAt,
    updatedAt: x.updatedAt,
    actions: {
      cancelAtPeriodEnd:
        hasProvider &&
        FAKE_CANCELLABLE.includes(x.status) &&
        !x.cancelAtPeriodEnd &&
        !periodOver,
      cancelNow:
        hasProvider &&
        (FAKE_CANCELLABLE.includes(x.status) || x.status === "DISPUTED"),
      changePlan:
        hasProvider &&
        ["ACTIVE", "TRIALING"].includes(x.status) &&
        fakeEffectivePlan(x) !== "FREE" &&
        !x.cancelAtPeriodEnd,
      clearDispute: x.status === "DISPUTED",
    },
  };
}

/** Keeps the fake person's account page in step with their subscription. */
function syncSubscriptionToUser(x: FakeSubscription) {
  const u = state.users.get(x.userId);
  if (!u) return;
  u.detail = {
    ...u.detail,
    subscription: {
      plan: x.plan,
      interval: x.interval,
      status: x.status,
      currentPeriodStart: x.currentPeriodStart,
      currentPeriodEnd: x.currentPeriodEnd,
      cancelAtPeriodEnd: x.cancelAtPeriodEnd,
      providerCustomerId: x.providerCustomerId,
      providerSubscriptionId: x.providerSubscriptionId,
      lastEventAt: x.lastEventAt,
    },
    effectivePlan: fakeEffectivePlan(x),
    generationBlocked: x.status === "DISPUTED",
  };
}

function demoUser(): FakeUser {
  const now = Date.now();
  const at = (minutesAgo: number) =>
    new Date(now - minutesAgo * 60_000).toISOString();
  const detail = defaultUserDetail(DEMO_USER_ID);
  return {
    detail: {
      ...detail,
      profile: {
        name: "Demo Person",
        email: "demo.person@example.com",
        emailMasked: false,
        username: "demoperson",
      },
      signInMethods: ["credential", "google"],
      subscription: {
        plan: "STANDARD",
        interval: "month",
        status: "ACTIVE",
        currentPeriodStart: at(60 * 24 * 10),
        currentPeriodEnd: at(-60 * 24 * 20),
        cancelAtPeriodEnd: false,
        providerCustomerId: "cust_demo_123",
        providerSubscriptionId: "sub_demo_123",
        lastEventAt: at(60 * 24 * 10),
      },
      effectivePlan: "STANDARD",
      credits: {
        planBalance: 1840,
        topupBalance: 0,
        total: 1840,
        allowancePlan: "STANDARD",
        allowanceKey: "creem:paid:txn_demo_1",
      },
      counts: {
        ...detail.counts,
        ownedWorkspaces: 4,
        supportTickets: 2,
        collaborators: 1,
        collaboratorLimit: 1,
      },
    },
    audit: [
      {
        id: "demo-audit-2",
        createdAt: at(30),
        action: "PASSWORD_CHANGED",
        actorType: "USER",
        actorUserId: DEMO_USER_ID,
        adminId: null,
        adminEmail: null,
        targetId: null,
        reason: null,
        ids: {},
      },
      {
        id: "demo-audit-1",
        createdAt: at(60 * 24 * 10),
        action: "USER_USERNAME_CLAIMED",
        actorType: "USER",
        actorUserId: DEMO_USER_ID,
        adminId: null,
        adminEmail: null,
        targetId: null,
        reason: null,
        ids: {},
      },
    ],
    sessions: [
      {
        ipAddress: "203.0.113.24",
        userAgent: "Mozilla/5.0",
        deviceLabel: "Chrome on macOS",
        country: "NG",
        client: "web",
        createdAt: at(30),
        lastActiveAt: at(5),
        expiresAt: at(-60 * 24 * 7),
        active: true,
      },
    ],
  };
}

let state = freshState();
resetFakeCredits(DEMO_USER_ID);
resetFakeBillingEvents(DEMO_USER_ID);
resetFakeMetrics(DEMO_USER_ID, DEMO_DISPUTED_USER_ID);

// ── Route handlers ─────────────────────────────────────────────────────────

type FakeContext = {
  /** Path parameters by name (`:key` → `params.key`). */
  params: Record<string, string>;
  query: URLSearchParams;
  /** The parsed JSON body (undefined when none). */
  body: unknown;
  /** The verified token claims (sub = the admin id, perms, reason…). */
  claims: {
    sub: string;
    email: string;
    perms: string[];
    rid?: string;
    reason?: string;
    ipSubject?: string;
    approvalId?: string;
    /** Step 5.2: credit-adjustment limits and an approved delta. */
    credits?: {
      limit: number | null;
      dailyLimit: number | null;
      approvedDelta?: number;
    };
  };
  meta: KlecxMeta;
  audience: string;
  /** The `Idempotency-Key` header (writes). */
  idempotencyKey: string | null;
};
type FakeResult =
  | { status: number; data: unknown }
  | {
      status: number;
      error: { code: string; message: string; details?: unknown };
    };
type FakeHandler = (ctx: FakeContext) => FakeResult | Promise<FakeResult>;

const ok = (data: unknown, status = 200): FakeResult => ({ status, data });
const fail = (
  status: number,
  code: string,
  message: string,
  details?: unknown
): FakeResult => ({
  status,
  error: { code, message, ...(details !== undefined ? { details } : {}) },
});

const featureBody = z.object({
  enabled: z.boolean(),
  reason: z.string().max(500).optional(),
});

const recoveryEmailBody = z
  .object({
    newEmail: z.string().email().max(254),
    identityCheck: z.string().trim().min(10).max(500),
  })
  .strict();
const recoveryRemoveBody = z
  .object({
    identityCheck: z.string().trim().min(10).max(500),
    sendPasswordLink: z.boolean().optional(),
  })
  .strict();

/** An admin row in a fake person's history, newest first (Step 4.3). */
function fakeAudit(
  u: FakeUser,
  action: string,
  claims: { sub: string; email: string; reason?: string; rid?: string }
) {
  u.audit.unshift({
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    action,
    actorType: "ADMIN",
    actorUserId: null,
    adminId: claims.sub,
    adminEmail: claims.email,
    targetId: u.detail.id,
    reason: claims.reason ?? null,
    ids: claims.rid ? { backofficeRequestId: claims.rid } : {},
  });
}

/** `"<METHOD> <pattern>"` → behaviour. */
const FAKE_ROUTES: Record<string, FakeHandler> = {
  // Step 3.5 — monitoring thresholds & AI budget (`server/klecx/fake-monitoring.ts`).
  ...fakeMonitoringRoutes(),
  // Step 6.5 — read-aloud audio cache (`server/klecx/fake-speech-cache.ts`).
  ...fakeSpeechCacheRoutes(),
  // Step 6.2 — business metrics & per-person limit hits (`server/klecx/fake-metrics.ts`).
  ...fakeMetricsRoutes({
    person: (id) => {
      const u = state.users.get(id);
      if (!u) return null;
      return {
        name: u.detail.profile.name,
        email: u.detail.profile.email,
        plan: u.detail.credits?.allowancePlan ?? "FREE",
      };
    },
  }),
  // Step 6.3 — the alerts inbox (`server/klecx/fake-alerts.ts`).
  ...fakeAlertRoutes(),
  // Step 6.4 — background jobs (`server/klecx/fake-jobs.ts`).
  ...fakeJobRoutes(),
  // Step 5.2 — credits (`server/klecx/fake-credits.ts`).
  ...fakeCreditRoutes({
    person: (id) => {
      const u = state.users.get(id);
      return u ? { deleted: u.detail.state.deletedAt !== null } : null;
    },
    audit: (id, claims, action) => {
      const u = state.users.get(id);
      if (u) fakeAudit(u, action, claims);
    },
  }),
  // Step 5.3 — billing events and checkouts (`server/klecx/fake-billing-events.ts`).
  ...fakeBillingEventRoutes({
    person: (id) => {
      const u = state.users.get(id);
      return u ? { email: u.detail.profile.email, deleted: u.detail.state.deletedAt !== null } : null;
    },
    audit: (id, claims, action) => {
      const u = state.users.get(id);
      if (u) fakeAudit(u, action, claims);
    },
  }),
  // Overrides first; then Step 3.4's per-month numbers once a test set any
  // (`setCostMonth`, `setStoredBytes`); otherwise Step 3.3's demo data.
  "GET /api/v1/admin/costs/summary": ({ query }) => {
    if (state.costOverrides.summary) return ok(state.costOverrides.summary);
    if (state.costMonths.size === 0 && state.storedBytes.size === 0) {
      const demo = resolveFakeRange(query);
      if (!demo.ok) return fail(400, demo.code, demo.message);
      return ok(buildFakeCostSummary(demo));
    }
    const range = fakeRange(query);
    if (!range) return fail(400, "validation_error", "Invalid range");
    return ok({
      range,
      current: fakeCostPeriod(range),
      previous: fakeCostPeriod(range),
      searches: {
        month: range.to.slice(0, 7),
        monthToDateRequests: 0,
        monthToDateQueries: 0,
        freeRequestsPerMonth: 5000,
        freeRequestsRemaining: 5000,
        today: range.to,
        todayRequests: 0,
        dailyRequestCap: 1500,
      },
    });
  },

  "GET /api/v1/admin/usage/snapshot": ({ query }) => {
    if (state.costOverrides.usageSnapshot)
      return ok(state.costOverrides.usageSnapshot);
    if (state.costMonths.size === 0 && state.storedBytes.size === 0) {
      const demo = resolveFakeRange(query);
      if (!demo.ok) return fail(400, demo.code, demo.message);
      return ok(buildFakeUsageSnapshot(demo));
    }
    const range = fakeRange(query);
    if (!range) return fail(400, "validation_error", "Invalid range");
    const days = [...state.storedBytes]
      .filter(([d]) => d >= range.from && d <= range.to)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([day, totalBytes]) => ({
        day,
        captured: true,
        storage: {
          attachmentBytes: totalBytes,
          attachmentCount: 0,
          speechCacheBytes: 0,
          speechCacheEntries: 0,
          speechCacheSeconds: 0,
          exportBytes: 0,
          supportScreenshotBytes: 0,
          totalBytes,
        },
        emails: { total: 0, notification: 0, authAndTransactional: 0 },
        accounts: {
          active: 0,
          payingTotal: 0,
          payingByPlan: null,
          payingByPlanInterval: null,
        },
      }));
    return ok({ range, latest: days[days.length - 1] ?? null, days });
  },

  "GET /api/v1/admin/meta": ({ meta, audience }) =>
    ok({ ...meta, environment: audience, version: "fake" }),

  "GET /api/v1/admin/features": () => ok([...state.features.values()]),

  "GET /api/v1/admin/features/history": ({ query }) => {
    const keyParam = query.get("key") ?? undefined;
    if (
      keyParam !== undefined &&
      !(FEATURE_KEYS as readonly string[]).includes(keyParam)
    ) {
      return fail(422, "validation_error", "Unknown feature switch key");
    }
    const rawLimit = query.get("limit");
    let limit = 50;
    if (rawLimit !== null) {
      const n = Number(rawLimit);
      if (!Number.isInteger(n) || n < 1 || n > 100) {
        return fail(422, "validation_error", "Invalid limit");
      }
      limit = n;
    }
    const cursor = query.get("cursor") ?? undefined;
    const filtered = state.featureHistory.filter(
      (e) => !keyParam || e.key === keyParam
    );
    let startIndex = 0;
    if (cursor) {
      const idx = filtered.findIndex((e) => e.id === cursor);
      if (idx >= 0) startIndex = idx + 1;
    }
    const page = filtered.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < filtered.length;
    return ok({
      items: page,
      nextCursor: hasMore && page.length > 0 ? page[page.length - 1]!.id : null,
    });
  },

  "PUT /api/v1/admin/features/:key": ({ params, body, claims }) => {
    const current = state.features.get(params.key!);
    if (!current) return fail(404, "not_found", "Feature not found");
    const parsed = featureBody.safeParse(body);
    if (!parsed.success) return fail(422, "validation_error", "Invalid input");
    const now = new Date().toISOString();
    const reason = parsed.data.reason?.trim() || null;
    // Like Klecx: a change is kept only while it differs from the default.
    const change = {
      reason,
      since: now,
      byUserId: null,
      byAdminId: claims.sub,
    };
    const atDefault = parsed.data.enabled === current.defaultEnabled;
    const next: KlecxFeatureState = {
      ...current,
      enabled: parsed.data.enabled && !current.disabledByEnv,
      paused: atDefault || parsed.data.enabled ? null : change,
      turnedOn: atDefault || !parsed.data.enabled ? null : change,
    };
    state.features.set(params.key!, next);
    state.featureHistory.unshift({
      id: randomUUID(),
      key: params.key!,
      action: parsed.data.enabled ? "FEATURE_RESUMED" : "FEATURE_PAUSED",
      reason,
      byAdminId: claims.sub,
      byAdminEmail: claims.email,
      byUserId: null,
      backofficeRequestId: claims.rid ?? null,
      createdAt: now,
    });
    return ok(next);
  },

  // ── Step 3.3: cost dashboards ───────────────────────────────────────────
  "GET /api/v1/admin/costs/timeseries": ({ query }) => {
    const range = resolveFakeRange(query);
    if (!range.ok) return fail(400, range.code, range.message);
    const parsedGroup = klecxCostGroupBySchema.safeParse(
      query.get("groupBy") ?? "none"
    );
    if (!parsedGroup.success)
      return fail(422, "validation_error", "Invalid groupBy");
    return ok(
      state.costOverrides.timeseries ??
        buildFakeCostTimeseries(range, parsedGroup.data)
    );
  },

  "GET /api/v1/admin/costs/breakdown": ({ query }) => {
    const range = resolveFakeRange(query);
    if (!range.ok) return fail(400, range.code, range.message);
    const parsedBy = klecxCostBreakdownBySchema.safeParse(
      query.get("by") ?? "kind"
    );
    if (!parsedBy.success) return fail(422, "validation_error", "Invalid by");
    return ok(
      state.costOverrides.breakdown ??
        buildFakeCostBreakdown(range, parsedBy.data)
    );
  },

  "GET /api/v1/admin/costs/unit-economics": ({ query }) => {
    const range = resolveFakeRange(query);
    if (!range.ok) return fail(400, range.code, range.message);
    return ok(
      state.costOverrides.unitEconomics ?? buildFakeUnitEconomics(range)
    );
  },

  "GET /api/v1/admin/costs/top-accounts": ({ query, claims }) => {
    const range = resolveFakeRange(query);
    if (!range.ok) return fail(400, range.code, range.message);
    const rawLimit = query.get("limit");
    const limit = rawLimit ? Number(rawLimit) : 50;
    if (!Number.isFinite(limit) || limit < 1 || limit > 200) {
      return fail(422, "validation_error", "Invalid limit");
    }
    const hasPii = claims.perms.includes("users.pii");
    if (state.costOverrides.topAccounts) {
      const overridden = state.costOverrides.topAccounts;
      return ok({
        ...overridden,
        hasPii,
        accounts: overridden.accounts.map((a) => ({
          ...a,
          email: hasPii ? a.email : null,
        })),
      });
    }
    return ok(buildFakeTopAccounts(range, limit, hasPii));
  },

  // ── Step 4.1: people ────────────────────────────────────────────────────
  "GET /api/v1/admin/users/search": ({ query, claims }) => {
    const q = (query.get("q") ?? "").trim();
    if (!q) return ok({ items: [], truncated: false });
    const pii = claims.perms.includes("users.pii");
    const handle = q.replace(/^@/, "").toLowerCase();
    const items: KlecxUserSearchResult[] = [];
    for (const u of state.users.values()) {
      const d = u.detail;
      const matchedBy: KlecxUserSearchResult["matchedBy"] | null =
        d.id === q
          ? "id"
          : d.profile.email.toLowerCase() === q.toLowerCase()
            ? "email"
            : d.profile.username === handle
              ? "username"
              : d.subscription?.providerCustomerId === q
                ? "customer_id"
                : d.subscription?.providerSubscriptionId === q
                  ? "subscription_id"
                  : pii &&
                      q.length >= 3 &&
                      d.profile.email.toLowerCase().startsWith(q.toLowerCase())
                    ? "email_prefix"
                    : null;
      if (!matchedBy) continue;
      items.push({
        id: d.id,
        email: pii ? d.profile.email : maskEmail(d.profile.email),
        emailMasked: !pii,
        username: pii ? d.profile.username : null,
        plan: d.effectivePlan,
        status: {
          deleted: d.state.deletedAt !== null,
          suspended: d.state.suspendedAt !== null,
          creditsFrozen: d.state.creditsFrozenAt !== null,
          disputed: d.subscription?.status === "DISPUTED",
        },
        createdAt: d.createdAt,
        matchedBy,
      });
    }
    items.sort(
      (a, b) =>
        Number(a.matchedBy === "email_prefix") -
        Number(b.matchedBy === "email_prefix")
    );
    return ok({ items: items.slice(0, 20), truncated: items.length > 20 });
  },

  "GET /api/v1/admin/users/:id": ({ params, claims }) => {
    const u = state.users.get(params.id!);
    if (!u) return fail(404, "not_found", "User not found");
    const pii = claims.perms.includes("users.pii");
    const d = u.detail;
    return ok({
      ...d,
      pii,
      profile: pii
        ? { ...d.profile, emailMasked: false }
        : {
            name: null,
            email: maskEmail(d.profile.email),
            emailMasked: true,
            username: null,
          },
      signInMethods: pii ? d.signInMethods : null,
      recentAudit: u.audit.slice(0, 10),
    });
  },

  "GET /api/v1/admin/users/:id/audit": ({ params, query }) => {
    const u = state.users.get(params.id!);
    if (!u) return fail(404, "not_found", "User not found");
    const limit = Math.min(Number(query.get("limit") ?? 50) || 50, 100);
    const cursor = query.get("cursor");
    let start = 0;
    if (cursor) {
      const at = u.audit.findIndex((e) => e.id === cursor);
      if (at < 0) return fail(400, "invalid_cursor", "Unknown cursor");
      start = at + 1;
    }
    const items = u.audit.slice(start, start + limit);
    const more = u.audit.length > start + limit;
    return ok({ items, nextCursor: more ? items[items.length - 1]!.id : null });
  },

  "GET /api/v1/admin/users/:id/sign-in-ips": ({ params, claims }) => {
    if (claims.ipSubject !== params.id || !claims.approvalId)
      return fail(
        403,
        "ip_reveal_not_approved",
        "An approved IP reveal for this person is required"
      );
    const u = state.users.get(params.id!);
    if (!u) return fail(404, "not_found", "User not found");
    return ok({ approvalId: claims.approvalId, items: u.sessions });
  },

  // ── Step 4.2: account actions (the fake changes its copy of the person
  // and adds an audit row like Klecx's, with the token's reason) ──────────
  "POST /api/v1/admin/users/:id/suspend": ({ params, body, claims }) =>
    actOn(params.id!, claims, "ADMIN_SUSPEND_USER", (d) => {
      const b = body as
        { reason?: string; freezeCredits?: boolean } | undefined;
      const now = new Date().toISOString();
      d.state.suspendedAt = d.state.suspendedAt ?? now;
      d.state.suspendedReason = b?.reason ?? null;
      if (b?.freezeCredits && !d.state.creditsFrozenAt) {
        d.state.creditsFrozenAt = now;
        d.state.creditsFrozenReason = b.reason ?? null;
      }
      d.account.activeSessions = 0;
      return {
        suspendedAt: d.state.suspendedAt,
        creditsFrozen: Boolean(b?.freezeCredits),
      };
    }),
  "POST /api/v1/admin/users/:id/unsuspend": ({ params, claims }) =>
    actOn(params.id!, claims, "ADMIN_UNSUSPEND_USER", (d) => {
      d.state.suspendedAt = null;
      d.state.suspendedReason = null;
      return { ok: true };
    }),
  "POST /api/v1/admin/users/:id/freeze-credits": ({ params, body, claims }) =>
    actOn(params.id!, claims, "ADMIN_FREEZE_CREDITS", (d) => {
      d.state.creditsFrozenAt = new Date().toISOString();
      d.state.creditsFrozenReason =
        (body as { reason?: string })?.reason ?? null;
      return { ok: true };
    }),
  "POST /api/v1/admin/users/:id/unfreeze-credits": ({ params, claims }) =>
    actOn(params.id!, claims, "ADMIN_UNFREEZE_CREDITS", (d) => {
      d.state.creditsFrozenAt = null;
      d.state.creditsFrozenReason = null;
      return { ok: true };
    }),
  "POST /api/v1/admin/users/:id/reset-username-limit": ({ params, claims }) =>
    actOn(params.id!, claims, "ADMIN_RESET_USERNAME_LIMIT", (d) => {
      d.state.usernameChangeCount = 0;
      return { success: true };
    }),
  "POST /api/v1/admin/users/:id/rename-username": ({
    params,
    body,
    claims,
  }) => {
    const username = String((body as { username?: unknown })?.username ?? "")
      .trim()
      .toLowerCase();
    if (
      !/^[a-z][a-z0-9_]{2,29}$/.test(username) ||
      RESERVED_GROUP_NAMES.includes(username)
    )
      return fail(400, "invalid_username", "This username is reserved.");
    const u = state.users.get(params.id!);
    if (!u) return fail(404, "not_found", "User not found");
    if (u.detail.state.deletedAt)
      return fail(409, "account_deleted", "This account is deleted");
    if (u.detail.profile.username === username)
      return fail(409, "same_username", "That is already the username");
    for (const [id, other] of state.users)
      if (id !== params.id && other.detail.profile.username === username)
        return fail(409, "username_taken", "Username is already taken.");
    return actOn(params.id!, claims, "ADMIN_RENAME_USERNAME", (d) => {
      const previous = d.profile.username;
      d.profile.username = username;
      return { previous, username };
    });
  },
  "POST /api/v1/admin/users/:id/reset-two-factor": ({
    params,
    body,
    claims,
  }) => {
    const identityCheck = String(
      (body as { identityCheck?: unknown })?.identityCheck ?? ""
    ).trim();
    if (identityCheck.length < 10 || identityCheck.length > 1000)
      return fail(422, "validation_error", "identityCheck is required");
    return actOn(params.id!, claims, "ADMIN_RESET_TWO_FACTOR", (d) => {
      const wasEnabled = d.state.twoFactorEnabled;
      d.state.twoFactorEnabled = false;
      d.state.twoFactorLockedUntil = null;
      return { ok: true, wasEnabled };
    });
  },
  "POST /api/v1/admin/users/:id/revoke-sessions": ({ params, claims }) =>
    actOn(params.id!, claims, "ADMIN_REVOKE_SESSIONS", (d) => {
      const revoked = d.account.activeSessions;
      d.account.activeSessions = 0;
      return { revoked };
    }),
  "GET /api/v1/admin/users/reserved-username-conflicts": () => {
    const items = [...state.users.values()]
      .filter(
        (u) =>
          !u.detail.state.deletedAt &&
          u.detail.profile.username !== null &&
          RESERVED_GROUP_NAMES.includes(u.detail.profile.username)
      )
      .map((u) => ({
        id: u.detail.id,
        username: u.detail.profile.username,
        reservedName: u.detail.profile.username!,
        createdAt: u.detail.createdAt,
      }));
    return ok({ checked: RESERVED_GROUP_NAMES.length, items });
  },

  // Step 4.4 — deletions and data exports.
  "GET /api/v1/admin/deletions": ({ query }) => {
    const status = query.get("status");
    const items = [...state.users.values()]
      .filter((u) => u.detail.state.deletion !== null)
      .map((u) => {
        const d = u.detail.state.deletion!;
        const err = d.purgedAt
          ? undefined
          : state.deletionErrors.get(u.detail.id);
        return {
          userId: u.detail.id,
          status: d.purgedAt ? "purged" : err ? "failed" : "pending",
          requestedAt: d.requestedAt,
          purgeAfter: d.purgeAfter,
          purgedAt: d.purgedAt,
          lastErrorCode: err?.code ?? null,
          lastAttemptAt: err?.at ?? (d.purgedAt ? d.purgedAt : null),
        };
      })
      .filter((i) => !status || i.status === status)
      .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
    return ok({ items, nextCursor: null });
  },
  "POST /api/v1/admin/users/:id/restore": ({ params, body, claims }) => {
    const identityCheck = String(
      (body as { identityCheck?: unknown })?.identityCheck ?? ""
    ).trim();
    if (identityCheck.length < 10 || identityCheck.length > 1000)
      return fail(422, "validation_error", "identityCheck is required");
    const u = state.users.get(params.id!);
    const d = u?.detail.state.deletion;
    if (!u || !d || !u.detail.state.deletedAt)
      return fail(404, "not_found", "Account deletion not found");
    if (d.purgedAt)
      return fail(409, "account_purged", "This account was already erased");
    if (state.deletionErrors.has(params.id!))
      return fail(
        409,
        "purge_started",
        "An erase of this account was started; it can't be restored"
      );
    if (Date.parse(d.purgeAfter) <= Date.now())
      return fail(
        409,
        "restore_window_over",
        "The account's restore period is over"
      );
    return actOn(params.id!, claims, "ADMIN_RESTORE_ACCOUNT", (detail) => {
      detail.state.deletedAt = null;
      detail.state.deletion = null;
      return { restored: true };
    });
  },
  "POST /api/v1/admin/users/:id/purge-deleted": ({ params, body, claims }) => {
    const u = state.users.get(params.id!);
    const d = u?.detail.state.deletion;
    if (!u || !d || !u.detail.state.deletedAt)
      return fail(404, "not_found", "Account deletion not found");
    if (d.purgedAt) return ok({ purged: false });
    const force = Boolean((body as { force?: unknown })?.force);
    if (!force && Date.parse(d.purgeAfter) > Date.now())
      return fail(
        409,
        "purge_not_due",
        "The account's grace period hasn't ended"
      );
    return actOn(
      params.id!,
      claims,
      "ADMIN_PURGE_DELETED_ACCOUNT",
      (detail) => {
        detail.state.deletion = { ...d, purgedAt: new Date().toISOString() };
        detail.profile = {
          name: "Deleted user",
          email: `deleted+${detail.id}@deleted.invalid`,
          emailMasked: false,
          username: null,
        };
        state.deletionErrors.delete(detail.id);
        state.exports.delete(detail.id);
        return { purged: true };
      }
    );
  },
  "GET /api/v1/admin/users/purged": ({ query }) => {
    const since = Date.parse(query.get("since") ?? "");
    if (Number.isNaN(since))
      return fail(422, "validation_error", "since must be a date");
    const items = [...state.users.values()]
      .map((u) => ({
        id: u.detail.id,
        purgedAt: u.detail.state.deletion?.purgedAt ?? null,
      }))
      .filter(
        (i): i is { id: string; purgedAt: string } =>
          i.purgedAt !== null && Date.parse(i.purgedAt) >= since
      )
      .sort((a, b) => a.purgedAt.localeCompare(b.purgedAt));
    return ok({ items, nextCursor: null });
  },
  "GET /api/v1/admin/users/:id/exports": ({ params }) => {
    if (!state.users.has(params.id!))
      return fail(404, "not_found", "User not found");
    const entry = state.exports.get(params.id!) ?? {
      exports: [],
      extraAllowed: false,
    };
    const now = Date.now();
    const recent = entry.exports.find(
      (e) =>
        (e.status === "READY" ||
          e.status === "EXPIRED" ||
          e.status === "PENDING") &&
        now - Date.parse(e.createdAt) < 86_400_000
    );
    return ok({
      exports: entry.exports,
      nextAllowedAt: recent
        ? new Date(Date.parse(recent.createdAt) + 86_400_000).toISOString()
        : null,
      extraAllowed: entry.extraAllowed,
    });
  },
  "POST /api/v1/admin/exports/:id/rerun": ({ params, claims }) => {
    for (const [userId, entry] of state.exports) {
      const found = entry.exports.find((e) => e.id === params.id);
      if (!found) continue;
      if (state.users.get(userId)?.detail.state.deletedAt)
        return fail(409, "account_deleted", "The account is deleted");
      if (found.status !== "FAILED")
        return fail(
          409,
          "export_not_failed",
          "Only a failed export can be run again"
        );
      return actOn(userId, claims, "ADMIN_RERUN_EXPORT", () => {
        const created: KlecxDataExport = {
          id: `exp_${randomUUID().slice(0, 12)}`,
          status: "PENDING",
          bytes: null,
          filesIncluded: 0,
          filesSkipped: 0,
          errorCode: null,
          createdAt: new Date().toISOString(),
          finishedAt: null,
          expiresAt: null,
        };
        entry.exports.unshift(created);
        return { export: created };
      });
    }
    return fail(404, "not_found", "Export not found");
  },
  "POST /api/v1/admin/users/:id/exports/allow-extra": ({ params, claims }) => {
    const u = state.users.get(params.id!);
    if (!u) return fail(404, "not_found", "User not found");
    if (u.detail.state.deletedAt)
      return fail(409, "account_deleted", "The account is deleted");
    return actOn(params.id!, claims, "ADMIN_ALLOW_EXTRA_EXPORT", () => {
      const entry = state.exports.get(params.id!) ?? {
        exports: [],
        extraAllowed: false,
      };
      entry.extraAllowed = true;
      state.exports.set(params.id!, entry);
      return { extraAllowed: true };
    });
  },

  // Step 4.3 — account access recovery (Klecx's rules, simplified: no
  // throwaway-domain list; emails and sessions only change in the fake's state).
  "POST /api/v1/admin/users/:id/change-email": ({ params, body, claims }) => {
    const u = state.users.get(params.id!);
    if (!u) return fail(404, "not_found", "User not found");
    const parsed = recoveryEmailBody.safeParse(body);
    if (!parsed.success) return fail(422, "validation_error", "Invalid input");
    if (u.detail.state.deletedAt)
      return fail(
        409,
        "account_deleted",
        "This account is deleted; restore it first"
      );
    const newEmail = parsed.data.newEmail.trim().toLowerCase();
    if (newEmail === u.detail.profile.email.toLowerCase())
      return fail(
        422,
        "same_email",
        "This is already the account's email address"
      );
    for (const [id, other] of state.users)
      if (
        id !== params.id &&
        other.detail.profile.email.toLowerCase() === newEmail
      )
        return fail(
          409,
          "email_in_use",
          "Another account uses this email address"
        );
    const revokedSessions = u.detail.account.activeSessions;
    u.detail = {
      ...u.detail,
      profile: { ...u.detail.profile, email: newEmail },
      account: { ...u.detail.account, emailVerified: true, activeSessions: 0 },
    };
    fakeAudit(u, "ADMIN_CHANGE_EMAIL", claims);
    return ok({ ok: true, revokedSessions });
  },

  "POST /api/v1/admin/users/:id/send-password-link": ({ params, claims }) => {
    const u = state.users.get(params.id!);
    if (!u) return fail(404, "not_found", "User not found");
    if (u.detail.state.deletedAt)
      return fail(
        409,
        "account_deleted",
        "This account is deleted; restore it first"
      );
    fakeAudit(u, "ADMIN_SEND_PASSWORD_LINK", claims);
    return ok({
      ok: true,
      hadPassword: (u.detail.signInMethods ?? []).includes("credential"),
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
  },

  "DELETE /api/v1/admin/users/:id/sign-in-methods/:provider": ({
    params,
    body,
    claims,
  }) => {
    const u = state.users.get(params.id!);
    if (!u) return fail(404, "not_found", "User not found");
    const parsed = recoveryRemoveBody.safeParse(body);
    if (!parsed.success) return fail(422, "validation_error", "Invalid input");
    if (u.detail.state.deletedAt)
      return fail(
        409,
        "account_deleted",
        "This account is deleted; restore it first"
      );
    const methods = u.detail.signInMethods ?? [];
    if (!methods.includes(params.provider!))
      return fail(404, "not_found", "Sign-in method not found");
    const remaining = methods.filter((m) => m !== params.provider);
    const sendLink = Boolean(parsed.data.sendPasswordLink);
    if (remaining.length === 0 && !sendLink)
      return fail(
        409,
        "last_sign_in_method",
        "This is the only way to sign in; send a set-password link in the same call"
      );
    const revokedSessions = u.detail.account.activeSessions;
    u.detail = {
      ...u.detail,
      signInMethods: remaining,
      account: { ...u.detail.account, activeSessions: 0 },
    };
    fakeAudit(u, "ADMIN_REMOVE_SIGN_IN_METHOD", claims);
    return ok({
      ok: true,
      provider: params.provider,
      passwordLinkSent: sendLink,
      revokedSessions,
    });
  },

  // ── Step 4.5: support tickets ───────────────────────────────────────────
  "GET /api/v1/admin/support-tickets": ({ query, claims }) => {
    const pii = claims.perms.includes("users.pii");
    const status = query.get("status");
    const topic = query.get("topic");
    const userId = query.get("userId");
    const newest = query.get("order") === "newest";
    const limit = Math.min(
      Math.max(Number(query.get("limit") ?? 50) || 50, 1),
      100
    );
    const cursor = query.get("cursor");
    const scoped = [...state.tickets.values()].filter(
      (t) => (!topic || t.topic === topic) && (!userId || t.userId === userId)
    );
    const counts = Object.fromEntries(
      TICKET_STATUSES.map((s) => [s, 0])
    ) as Record<TicketStatus, number>;
    for (const t of scoped) counts[t.status] += 1;
    const sorted = scoped
      .filter((t) => !status || t.status === status)
      .sort((a, b) =>
        a.createdAt === b.createdAt
          ? a.id.localeCompare(b.id)
          : a.createdAt.localeCompare(b.createdAt)
      );
    if (newest) sorted.reverse();
    let start = 0;
    if (cursor) {
      const i = sorted.findIndex((t) => t.id === cursor);
      if (i < 0) return fail(400, "invalid_cursor", "Unknown cursor");
      start = i + 1;
    }
    const page = sorted.slice(start, start + limit);
    return ok({
      items: page.map((t) => ({
        id: t.id,
        topic: t.topic,
        status: t.status,
        createdAt: t.createdAt,
        userId: t.userId,
        email: pii ? t.email : maskEmail(t.email),
        emailMasked: !pii,
        screenshotCount: t.screenshots.length,
      })),
      nextCursor:
        start + limit < sorted.length ? page[page.length - 1]!.id : null,
      counts,
    });
  },

  "GET /api/v1/admin/support-tickets/:id": ({ params, claims }) => {
    const t = state.tickets.get(params.id!);
    if (!t) return fail(404, "not_found", "Support ticket not found");
    const pii = claims.perms.includes("users.pii");
    const u = t.userId ? state.users.get(t.userId) : undefined;
    const d = u?.detail;
    return ok({
      id: t.id,
      topic: t.topic,
      status: t.status,
      createdAt: t.createdAt,
      userId: t.userId,
      email: pii ? t.email : maskEmail(t.email),
      emailMasked: !pii,
      message: t.message,
      diagnostics: t.diagnostics,
      screenshots: t.screenshots,
      screenshotLinksExpireAt:
        t.screenshots.length > 0
          ? new Date(Date.now() + 600_000).toISOString()
          : null,
      screenshotsDeleteAfter: new Date(
        new Date(t.createdAt).getTime() + 90 * 86_400_000
      ).toISOString(),
      person: d
        ? {
            id: d.id,
            deleted: d.state.deletedAt !== null,
            suspended: d.state.suspendedAt !== null,
            effectivePlan: d.effectivePlan,
            subscription: d.subscription
              ? {
                  plan: d.subscription.plan,
                  status: d.subscription.status,
                  cancelAtPeriodEnd: d.subscription.cancelAtPeriodEnd,
                  currentPeriodEnd: d.subscription.currentPeriodEnd,
                }
              : null,
          }
        : null,
      refund: t.topic === "billing" && d ? t.refund : null,
    });
  },

  "PATCH /api/v1/admin/support-tickets/:id": ({ params, body, claims }) => {
    const t = state.tickets.get(params.id!);
    if (!t) return fail(404, "not_found", "Support ticket not found");
    const parsed = z
      .object({ status: z.enum(TICKET_STATUSES) })
      .strict()
      .safeParse(body);
    if (!parsed.success) return fail(422, "validation_error", "Invalid status");
    const previousStatus = t.status;
    if (previousStatus === parsed.data.status)
      return ok({ id: t.id, status: t.status, previousStatus, changed: false });
    t.status = parsed.data.status;
    const u = t.userId ? state.users.get(t.userId) : undefined;
    if (u) {
      u.audit.unshift({
        id: `fake-audit-${randomUUID().slice(0, 12)}`,
        createdAt: new Date().toISOString(),
        action: "ADMIN_SET_TICKET_STATUS",
        actorType: "ADMIN",
        actorUserId: null,
        adminId: claims.sub,
        adminEmail: claims.email,
        targetId: u.detail.id,
        reason: claims.reason ?? null,
        ids: { ticketId: t.id },
      });
    }
    return ok({ id: t.id, status: t.status, previousStatus, changed: true });
  },

  // Step 4.6 — collaborator-limit grace periods.
  "GET /api/v1/admin/member-limit-graces": ({ query, claims }) => {
    const pii = claims.perms.includes("users.pii");
    const stateFilter = query.get("state");
    const all = [...state.memberLimitGraces.values()];
    const activeCount = all.filter((g) => g.enforcedAt === null).length;
    const enforcedCount = all.filter((g) => g.enforcedAt !== null).length;
    const filtered = all.filter((g) => {
      if (stateFilter === "active") return g.enforcedAt === null;
      if (stateFilter === "enforced") return g.enforcedAt !== null;
      return true;
    });
    if (stateFilter === "enforced") {
      filtered.sort((a, b) =>
        (b.enforcedAt ?? "").localeCompare(a.enforcedAt ?? "")
      );
    } else {
      filtered.sort((a, b) => a.graceEndsAt.localeCompare(b.graceEndsAt));
    }
    const items = filtered.map((g) => ({
      id: g.id,
      ownerId: g.ownerId,
      ownerName: pii ? g.ownerName : null,
      ownerEmail: pii ? g.ownerEmail : maskEmail(g.ownerEmail),
      ownerEmailMasked: !pii,
      plan: g.plan,
      collaborators: g.collaborators,
      limit: g.limit,
      currentLimit: g.currentLimit,
      suspendedMembersCount: g.suspendedMembersCount,
      state: g.enforcedAt ? ("enforced" as const) : ("active" as const),
      graceEndsAt: g.graceEndsAt,
      enforcedAt: g.enforcedAt,
      createdAt: g.createdAt,
    }));
    return ok({
      items,
      counts: { active: activeCount, enforced: enforcedCount },
      nextCursor: null,
      hasPii: pii,
    });
  },
  "POST /api/v1/admin/users/:id/member-limit-grace/extend": ({
    params,
    body,
    claims,
  }) => {
    const parsed = z
      .object({
        days: z.number().int().min(1).max(30),
        reason: z.string().trim().min(3).max(500).optional(),
      })
      .strict()
      .safeParse(body);
    if (!parsed.success)
      return fail(422, "validation_error", "Invalid extend payload");
    const reason = (parsed.data.reason ?? claims.reason ?? "").trim();
    if (reason.length < 3 || reason.length > 500) {
      return fail(
        422,
        "validation_error",
        "Reason must be between 3 and 500 characters"
      );
    }
    const g = state.memberLimitGraces.get(params.id!);
    if (!g)
      return fail(
        404,
        "not_found",
        "Collaborator-limit grace period not found"
      );
    if (g.enforcedAt !== null) {
      return fail(
        409,
        "grace_already_enforced",
        "This grace period has already been enforced; restore members instead"
      );
    }
    const previousGraceEndsAt = g.graceEndsAt;
    const now = Date.now();
    const base = Math.max(Date.parse(g.graceEndsAt), now);
    g.graceEndsAt = new Date(
      base + parsed.data.days * 24 * 60 * 60 * 1000
    ).toISOString();
    const u = state.users.get(params.id!);
    if (u) {
      u.detail.collaboratorGrace = {
        limit: g.limit,
        graceEndsAt: g.graceEndsAt,
        enforcedAt: null,
        active: true,
      };
      u.audit.unshift({
        id: `fake-audit-${randomUUID().slice(0, 12)}`,
        createdAt: new Date().toISOString(),
        action: "ADMIN_EXTEND_MEMBER_LIMIT_GRACE",
        actorType: "ADMIN",
        actorUserId: null,
        adminId: claims.sub,
        adminEmail: claims.email,
        targetId: params.id!,
        reason,
        ids: {},
      });
    }
    return ok({
      ownerId: g.ownerId,
      limit: g.limit,
      previousGraceEndsAt,
      graceEndsAt: g.graceEndsAt,
      daysAdded: parsed.data.days,
    });
  },
  "POST /api/v1/admin/users/:id/member-limit-grace/restore": ({
    params,
    body,
    claims,
  }) => {
    const parsed = z
      .object({ reason: z.string().trim().min(3).max(500).optional() })
      .strict()
      .safeParse(body ?? {});
    if (!parsed.success)
      return fail(422, "validation_error", "Invalid restore payload");
    const reason = (parsed.data.reason ?? claims.reason ?? "").trim();
    if (reason.length < 3 || reason.length > 500) {
      return fail(
        422,
        "validation_error",
        "Reason must be between 3 and 500 characters"
      );
    }
    const g = state.memberLimitGraces.get(params.id!);
    if (!g)
      return fail(
        404,
        "not_found",
        "Collaborator-limit grace period not found"
      );
    // Like Klecx: restoring deletes the grace, so it's refused while the
    // grace runs and the owner is still over their current limit.
    if (g.enforcedAt === null && g.collaborators > g.currentLimit) {
      return fail(
        409,
        "grace_active",
        "The grace period is still running and the owner is still over their limit; extend it instead"
      );
    }
    const room = Math.max(0, g.currentLimit - g.collaborators);
    const restoredCount = Math.min(g.suspendedMembersCount, room);
    state.memberLimitGraces.delete(params.id!);
    const u = state.users.get(params.id!);
    if (u) {
      u.detail.collaboratorGrace = null;
      u.audit.unshift({
        id: `fake-audit-${randomUUID().slice(0, 12)}`,
        createdAt: new Date().toISOString(),
        action: "ADMIN_RESTORE_MEMBER_LIMIT",
        actorType: "ADMIN",
        actorUserId: null,
        adminId: claims.sub,
        adminEmail: claims.email,
        targetId: params.id!,
        reason,
        ids: {},
      });
    }
    return ok({ ownerId: g.ownerId, restoredCount });
  },
  // ── Step 5.1: subscriptions ─────────────────────────────────────────────
  "GET /api/v1/admin/users/:id/subscription": ({ params }) => {
    const u = state.users.get(params.id!);
    if (!u) return fail(404, "not_found", "User not found");
    const x = [...state.subscriptions.values()].find(
      (s) => s.userId === params.id
    );
    return ok({
      userId: params.id,
      effectivePlan: x ? fakeEffectivePlan(x) : "FREE",
      generationBlocked: x?.status === "DISPUTED",
      subscription: x ? fakeSubscriptionView(x) : null,
      credits: u.detail.credits
        ? {
            planBalance: u.detail.credits.planBalance,
            topupBalance: u.detail.credits.topupBalance,
            allowancePlan: u.detail.credits.allowancePlan,
            frozen: u.detail.state.creditsFrozenAt !== null,
          }
        : null,
      refund: x ? x.refund : null,
      refundPolicy: {
        firstPurchaseDays: 14,
        firstPurchaseMaxUsedPct: 20,
        renewalDays: 7,
      },
      refundApprovals: x ? x.refundApprovals : [],
      plans: FAKE_PLANS,
    });
  },

  "GET /api/v1/admin/subscriptions": ({ query }) => {
    const status = query.get("status");
    const limit = Math.min(
      Math.max(Number(query.get("limit") ?? 50) || 50, 1),
      100
    );
    const cursor = query.get("cursor");
    const all = [...state.subscriptions.values()]
      .filter((x) => !status || x.status === status)
      .sort((a, b) =>
        a.updatedAt === b.updatedAt
          ? b.id.localeCompare(a.id)
          : b.updatedAt.localeCompare(a.updatedAt)
      );
    let start = 0;
    if (cursor) {
      const i = all.findIndex((x) => x.id === cursor);
      if (i < 0) return fail(400, "invalid_cursor", "Unknown cursor");
      start = i + 1;
    }
    const page = all.slice(start, start + limit);
    return ok({
      items: page.map((x) => ({
        ...fakeSubscriptionView(x),
        effectivePlan: fakeEffectivePlan(x),
        disputedAt: x.disputedAt,
      })),
      nextCursor: start + limit < all.length ? page[page.length - 1]!.id : null,
      total: all.length,
    });
  },

  "POST /api/v1/admin/subscriptions/:id/cancel": ({ params, body, claims }) => {
    const x = state.subscriptions.get(params.id!);
    if (!x) return fail(404, "not_found", "Subscription not found");
    const parsed = z
      .object({ when: z.enum(["period_end", "now"]) })
      .strict()
      .safeParse(body);
    if (!parsed.success) return fail(422, "validation_error", "Invalid body");
    if (!claims.reason)
      return fail(400, "reason_required", "A reason is required");
    const planBefore = fakeEffectivePlan(x);
    let changed = true;
    if (parsed.data.when === "period_end") {
      if (!x.providerSubscriptionId || !FAKE_CANCELLABLE.includes(x.status))
        return fail(
          409,
          "not_cancellable",
          "This subscription can't be cancelled at the period end"
        );
      changed = !x.cancelAtPeriodEnd;
      x.cancelAtPeriodEnd = true;
    } else {
      if (!x.providerSubscriptionId)
        return fail(404, "not_found", "Subscription not found");
      if (![...FAKE_CANCELLABLE, "DISPUTED"].includes(x.status))
        return fail(
          409,
          "subscription_ended",
          "This subscription has already ended"
        );
      x.cancelAtPeriodEnd = false;
      if (x.status !== "DISPUTED") x.status = "CANCELED";
    }
    x.updatedAt = new Date().toISOString();
    syncSubscriptionToUser(x);
    const u = state.users.get(x.userId);
    if (u) fakeAudit(u, "ADMIN_CANCEL_SUBSCRIPTION", claims);
    return ok({
      subscription: fakeSubscriptionView(x),
      changed,
      planBefore,
      planAfter: fakeEffectivePlan(x),
    });
  },

  "POST /api/v1/admin/subscriptions/:id/change-plan": ({
    params,
    body,
    claims,
  }) => {
    const x = state.subscriptions.get(params.id!);
    if (!x) return fail(404, "not_found", "Subscription not found");
    const parsed = z
      .object({
        plan: z.enum(["LITE", "STANDARD", "PRO"]),
        interval: z.enum(["month", "year"]),
        proration: z.enum([
          "charge_immediately",
          "charge_next_invoice",
          "none",
        ]),
        creditsAction: z.union([
          z.literal("none"),
          z.literal("set_to_plan"),
          z.object({ adjust: z.number().int().min(-5000).max(5000) }).strict(),
        ]),
      })
      .strict()
      .safeParse(body);
    if (!parsed.success) return fail(422, "validation_error", "Invalid body");
    if (!claims.reason)
      return fail(400, "reason_required", "A reason is required");
    const planBefore = fakeEffectivePlan(x);
    if (
      !x.providerSubscriptionId ||
      !["ACTIVE", "TRIALING"].includes(x.status) ||
      planBefore === "FREE"
    )
      return fail(
        409,
        "subscription_not_active",
        "Only an active subscription can change plan"
      );
    if (x.cancelAtPeriodEnd)
      return fail(
        409,
        "cancel_scheduled",
        "A cancellation is scheduled; it must be undone first"
      );
    const { plan, interval, creditsAction } = parsed.data;
    if (x.plan === plan && x.interval === interval)
      return fail(409, "same_plan", "This is already the plan");
    const order = ["FREE", "LITE", "STANDARD", "PRO"];
    const upgrade =
      !(x.interval === "year" && interval === "month") &&
      (order.indexOf(plan) > order.indexOf(x.plan) ||
        (plan === x.plan && x.interval === "month" && interval === "year"));
    x.plan = plan;
    x.interval = interval;
    x.updatedAt = new Date().toISOString();
    const u = state.users.get(x.userId);
    let creditsDelta: number | null = 0;
    let creditsError: string | null = null;
    let balance: { planBalance: number; topupBalance: number } | null = null;
    if (u?.detail.credits) {
      const c = u.detail.credits;
      const allowance = FAKE_PLANS.find((p) => p.key === plan)!.credits;
      if (creditsAction === "set_to_plan") {
        creditsDelta = allowance - c.planBalance;
        c.planBalance = allowance;
      } else if (typeof creditsAction === "object") {
        const n = creditsAction.adjust;
        if (n > 0) {
          c.planBalance += n;
          creditsDelta = n;
        } else if (c.planBalance + c.topupBalance < -n) {
          creditsDelta = null;
          creditsError = "bad_request";
        } else {
          const fromPlan = Math.min(c.planBalance, -n);
          c.planBalance -= fromPlan;
          c.topupBalance -= -n - fromPlan;
          creditsDelta = n;
        }
      }
      c.total = c.planBalance + c.topupBalance;
      c.allowancePlan = plan;
      balance = { planBalance: c.planBalance, topupBalance: c.topupBalance };
    }
    syncSubscriptionToUser(x);
    if (u) fakeAudit(u, "ADMIN_CHANGE_PLAN", claims);
    return ok({
      subscription: fakeSubscriptionView(x),
      kind: upgrade ? "upgrade" : "downgrade",
      planBefore,
      planAfter: fakeEffectivePlan(x),
      creditsDelta,
      creditsError,
      balance,
    });
  },

  "POST /api/v1/admin/subscriptions/:id/clear-dispute": ({
    params,
    body,
    claims,
  }) => {
    const x = state.subscriptions.get(params.id!);
    if (!x) return fail(404, "not_found", "Subscription not found");
    const parsed = z
      .object({ status: z.enum(["ACTIVE", "CANCELED", "EXPIRED"]) })
      .strict()
      .safeParse(body);
    if (!parsed.success) return fail(422, "validation_error", "Invalid body");
    if (!claims.reason)
      return fail(400, "reason_required", "A reason is required");
    if (x.status !== "DISPUTED")
      return fail(409, "not_disputed", "This subscription is not disputed");
    const planBefore = fakeEffectivePlan(x);
    x.status = parsed.data.status;
    if (x.status !== "ACTIVE") x.cancelAtPeriodEnd = false;
    x.updatedAt = new Date().toISOString();
    syncSubscriptionToUser(x);
    const u = state.users.get(x.userId);
    if (u) fakeAudit(u, "ADMIN_CLEAR_DISPUTE", claims);
    return ok({
      subscription: fakeSubscriptionView(x),
      planBefore,
      planAfter: fakeEffectivePlan(x),
    });
  },

  // ── Step 5.4: dispute evidence pack ─────────────────────────────────────
  "GET /api/v1/admin/subscriptions/:id/dispute-evidence": ({
    params,
    query,
    claims,
  }) => {
    const x = state.subscriptions.get(params.id!);
    if (!x) return fail(404, "not_found", "Subscription not found");
    const u = state.users.get(x.userId);
    if (!u) return fail(404, "not_found", "User not found");
    const paymentId = query.get("paymentId")?.trim() || null;
    const defaultTxId = `tx_demo_${x.id}`;
    if (paymentId && paymentId !== defaultTxId && paymentId !== `pay_${x.id}`) {
      return fail(404, "not_found", "Payment not found");
    }
    const now = new Date().toISOString();
    const hasPii = claims.perms.includes("users.pii");
    const includeIps =
      claims.ipSubject === x.userId &&
      typeof claims.approvalId === "string" &&
      claims.approvalId.length > 0 &&
      claims.perms.includes("users.ip.request");
    const periodStart = x.currentPeriodStart ?? x.createdAt;
    const periodEnd = x.currentPeriodEnd ?? now;
    const planCredits =
      FAKE_PLANS.find((p) => p.key === x.plan)?.credits ?? 800;
    fakeAudit(u, "ADMIN_EXPORTED_DISPUTE_EVIDENCE", claims);
    return ok({
      generatedAt: now,
      subscription: {
        id: x.id,
        userId: x.userId,
        plan: x.plan,
        interval: x.interval,
        status: x.status,
        currentPeriodStart: x.currentPeriodStart,
        currentPeriodEnd: x.currentPeriodEnd,
        cancelAtPeriodEnd: x.cancelAtPeriodEnd,
        providerCustomerId: x.providerCustomerId,
        providerSubscriptionId: x.providerSubscriptionId,
        createdAt: x.createdAt,
        updatedAt: x.updatedAt,
      },
      account: {
        userId: x.userId,
        email: hasPii
          ? u.detail.profile.email
          : maskEmail(u.detail.profile.email),
        emailMasked: !hasPii,
        emailVerified: u.detail.account.emailVerified,
        createdAt: u.detail.createdAt,
        deletedAt: u.detail.state.deletedAt,
        suspendedAt: u.detail.state.suspendedAt,
      },
      terms: {
        version: "2026-11-24",
        consentVersionCurrent: "2026-11-21",
        refundPolicyPath: "/terms#subscriptions",
      },
      payment: {
        paymentId: paymentId ?? `pay_${x.id}`,
        transactionId: defaultTxId,
        paidAt: x.refund.paidAt ?? periodStart,
        creditsGranted: planCredits,
        periodStart,
        periodEnd,
      },
      refundEligibility: x.refund,
      billingEvents: [
        {
          id: `be_paid_${x.id}`,
          provider: "creem",
          providerEventId: `evt_paid_${x.id}`,
          type: "subscription.paid",
          status: "PROCESSED",
          error: null,
          receivedAt: x.refund.paidAt ?? periodStart,
          processedAt: x.refund.paidAt ?? periodStart,
          transactionId: defaultTxId,
          subscriptionId: x.providerSubscriptionId,
          customerId: x.providerCustomerId,
          refundId: null,
          disputeId: null,
          grossPaymentCents: 1500,
          taxCents: 0,
          refundExTaxCents: 0,
          disputeExTaxCents: 0,
        },
        ...(x.disputedAt
          ? [
              {
                id: `be_disp_${x.id}`,
                provider: "creem",
                providerEventId: `evt_disp_${x.id}`,
                type: "dispute.created",
                status: "PROCESSED",
                error: null,
                receivedAt: x.disputedAt,
                processedAt: x.disputedAt,
                transactionId: defaultTxId,
                subscriptionId: x.providerSubscriptionId,
                customerId: x.providerCustomerId,
                refundId: null,
                disputeId: `disp_${x.id}`,
                grossPaymentCents: 0,
                taxCents: 0,
                refundExTaxCents: 0,
                disputeExTaxCents: 1500,
              },
            ]
          : []),
      ],
      consents: [
        {
          id: `bc_${x.id}`,
          kind: "checkout",
          plan: x.plan,
          interval: x.interval,
          version: "2026-11-21",
          checkoutId: `chk_${x.id}`,
          createdAt: x.createdAt,
        },
      ],
      creditLedger: [
        {
          id: `cl_grant_${x.id}`,
          type: "GRANT",
          planDelta: planCredits,
          topupDelta: 0,
          planAfter: planCredits,
          topupAfter: 0,
          generationId: null,
          reason: "subscription.paid",
          estimated: false,
          createdAt: x.refund.paidAt ?? periodStart,
        },
        {
          id: `cl_use_${x.id}`,
          type: "SETTLE",
          planDelta: -120,
          topupDelta: 0,
          planAfter: Math.max(0, planCredits - 120),
          topupAfter: 0,
          generationId: `gen_demo_${x.id}`,
          reason: "generation",
          estimated: false,
          createdAt: x.updatedAt,
        },
      ],
      creditLedgerTruncated: false,
      usage: {
        totalCalls: 3,
        totalCreditsCharged: 120,
        byKind: [{ kind: "TEXT", calls: 3, creditsCharged: 120 }],
        byDay: [
          {
            day: periodStart.slice(0, 10),
            calls: 3,
            creditsCharged: 120,
          },
        ],
        activityCounts: [
          {
            action: "workspace.created",
            count: 2,
            firstAt: periodStart,
            lastAt: x.updatedAt,
          },
        ],
      },
      ipsIncluded: includeIps,
      ipRevealApprovalId: includeIps ? (claims.approvalId ?? null) : null,
      signIns: u.sessions.map((s) => ({
        createdAt: s.createdAt,
        lastActiveAt: s.lastActiveAt,
        expiresAt: s.expiresAt,
        active: s.active,
        deviceLabel: s.deviceLabel,
        country: s.country,
        client: s.client,
        ipAddress: includeIps ? s.ipAddress : null,
      })),
    });
  },

  // ── Step 5.5: billing drifts ────────────────────────────────────────────
  "GET /api/v1/admin/billing-drifts": ({ query }) => {
    const resolved = query.get("state") === "resolved";
    const limit = Math.min(
      Math.max(Number(query.get("limit") ?? 50) || 50, 1),
      100
    );
    const cursor = query.get("cursor");
    const all = [...state.billingDrifts.values()]
      .filter((d) => (d.resolvedAt !== null) === resolved)
      .sort((a, b) =>
        (resolved ? b.resolvedAt! : b.detectedAt).localeCompare(
          resolved ? a.resolvedAt! : a.detectedAt
        )
      );
    let start = 0;
    if (cursor) {
      const i = all.findIndex((d) => d.id === cursor);
      if (i < 0) return fail(400, "invalid_cursor", "Unknown cursor");
      start = i + 1;
    }
    const page = all.slice(start, start + limit);
    const drifts = [...state.billingDrifts.values()];
    return ok({
      items: page.map(fakeDriftView),
      nextCursor: start + limit < all.length ? page[page.length - 1]!.id : null,
      counts: {
        open: drifts.filter((d) => d.resolvedAt === null).length,
        resolved: drifts.filter((d) => d.resolvedAt !== null).length,
      },
    });
  },

  "POST /api/v1/admin/billing-drifts/:id/resync": ({ params, claims }) => {
    const d = state.billingDrifts.get(params.id!);
    if (!d) return fail(404, "not_found", "Billing drift not found");
    if (!claims.reason)
      return fail(400, "reason_required", "A reason is required");
    if (d.resolvedAt)
      return fail(409, "drift_resolved", "This drift is already resolved");
    const x = state.subscriptions.get(d.subscriptionId);
    if (!x) return fail(404, "not_found", "Subscription not found");
    if (x.providerSubscriptionId !== d.providerSubscriptionId)
      return fail(
        409,
        "subscription_replaced",
        "The person's subscription changed since this drift was found"
      );
    if (d.provider.status === null)
      return fail(
        409,
        "missing_at_provider",
        "The billing provider has no such subscription"
      );
    const before = fakeDriftCurrent(x)!;
    const status = FAKE_PROVIDER_TO_LOCAL[d.provider.status];
    if (!status)
      return fail(
        409,
        "unknown_provider_status",
        "The provider's status can't be applied"
      );
    // As Klecx's state machine: DISPUTED stays; no credits change.
    if (x.status !== "DISPUTED") x.status = status;
    if (d.provider.status === "scheduled_cancel") x.cancelAtPeriodEnd = true;
    if (d.provider.status === "active") x.cancelAtPeriodEnd = false;
    if (d.provider.currentPeriodEnd)
      x.currentPeriodEnd = d.provider.currentPeriodEnd;
    if (d.provider.plan) x.plan = d.provider.plan;
    if (d.provider.interval) x.interval = d.provider.interval;
    const now = new Date().toISOString();
    x.lastEventAt = now;
    x.updatedAt = now;
    syncSubscriptionToUser(x);
    d.resolvedAt = now;
    d.resolution = "resynced";
    d.resolvedByAdminId = claims.sub;
    d.resolveReason = claims.reason;
    const u = state.users.get(x.userId);
    if (u) fakeAudit(u, "ADMIN_RESYNC_BILLING_DRIFT", claims);
    return ok({
      driftId: d.id,
      resolved: true,
      remainingReasons: [],
      event:
        d.provider.status === "past_due" || d.provider.status === "unpaid"
          ? "subscription.past_due"
          : ["paused", "canceled", "expired"].includes(d.provider.status)
            ? `subscription.${d.provider.status}`
            : "subscription.update",
      applied: true,
      before,
      after: fakeDriftCurrent(x),
    });
  },

  "POST /api/v1/admin/billing-drifts/:id/dismiss": ({ params, body, claims }) => {
    const d = state.billingDrifts.get(params.id!);
    if (!d) return fail(404, "not_found", "Billing drift not found");
    const parsed = z
      .object({ reason: z.string().trim().min(3).max(500) })
      .strict()
      .safeParse(body);
    if (!parsed.success) return fail(422, "validation_error", "Invalid body");
    if (d.resolvedAt)
      return fail(409, "drift_resolved", "This drift is already resolved");
    d.resolvedAt = new Date().toISOString();
    d.resolution = "dismissed";
    d.resolvedByAdminId = claims.sub;
    d.resolveReason = parsed.data.reason;
    const u = state.users.get(d.userId);
    if (u) fakeAudit(u, "ADMIN_DISMISS_BILLING_DRIFT", claims);
    return ok({ driftId: d.id, resolution: "dismissed" });
  },

  "POST /api/v1/admin/refund-approvals": ({ body, claims }) => {
    const parsed = z
      .object({
        subscriptionId: z.string().min(1).max(64),
        amountCents: z.number().int().min(1).max(1_000_000),
        note: z.string().trim().min(3).max(1000),
      })
      .strict()
      .safeParse(body);
    if (!parsed.success) return fail(422, "validation_error", "Invalid body");
    if (!claims.reason)
      return fail(400, "reason_required", "A reason is required");
    const x = state.subscriptions.get(parsed.data.subscriptionId);
    if (!x) return fail(404, "not_found", "Subscription not found");
    const approval: KlecxRefundApproval = {
      id: `fake-audit-${randomUUID().slice(0, 12)}`,
      subscriptionId: x.id,
      amountCents: parsed.data.amountCents,
      note: parsed.data.note,
      eligibleAtApproval: x.refund.eligible,
      ruleAtApproval: x.refund.rule,
      adminId: claims.sub,
      adminEmail: claims.email,
      createdAt: new Date().toISOString(),
    };
    x.refundApprovals.unshift(approval);
    const u = state.users.get(x.userId);
    if (u) fakeAudit(u, "ADMIN_REFUND_APPROVED", claims);
    return ok({
      id: approval.id,
      createdAt: approval.createdAt,
      refund: x.refund,
    });
  },

  "GET /api/v1/admin/users/:id/costs": ({ params, query }) => {
    const u = state.users.get(params.id!);
    if (!u) return fail(404, "not_found", "User not found");
    const range = resolveFakeRange(query);
    if (!range.ok) return fail(400, range.code, range.message);
    return ok(
      state.costOverrides.userCosts ?? buildFakeUserCosts(params.id!, range)
    );
  },

  // Step 4.7 — blocked sign-up email domains.
  "GET /api/v1/admin/blocked-domains": () => {
    const items = Array.from(state.blockedDomains.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    return ok({ items, builtIn: [...FAKE_BUILT_IN_BLOCKED_DOMAINS] });
  },

  "POST /api/v1/admin/blocked-domains": ({ body, claims }) => {
    const parsed = z
      .object({
        domain: z.string().trim().min(1).max(255),
        reason: z.string().trim().min(3).max(500),
      })
      .strict()
      .safeParse(body);
    if (!parsed.success) {
      return fail(400, "validation_error", "Invalid domain or reason");
    }
    const domain = normalizeBlockedDomain(parsed.data.domain);
    if (!domain) {
      return fail(
        400,
        "invalid_domain",
        "Enter a valid domain name (for example example.com)"
      );
    }
    // Like Klecx: the domain or one of its parents (review fix, 2026-12-17).
    const parents = domain
      .split(".")
      .slice(0, -1)
      .map((_, i, parts) =>
        [...parts.slice(i), domain.split(".").at(-1)].join(".")
      );
    if (
      parents.some((d) =>
        (FAKE_BUILT_IN_BLOCKED_DOMAINS as readonly string[]).includes(d)
      )
    ) {
      return fail(
        409,
        "domain_already_built_in",
        "This domain is already on the built-in blocked list"
      );
    }
    if (parents.some((d) => state.blockedDomains.has(d))) {
      return fail(
        409,
        "domain_already_blocked",
        "This domain is already blocked"
      );
    }
    const item: KlecxBlockedDomain = {
      domain,
      reason: parsed.data.reason,
      addedByAdminId: claims.sub,
      createdAt: new Date().toISOString(),
    };
    state.blockedDomains.set(domain, item);
    return ok(item);
  },

  "DELETE /api/v1/admin/blocked-domains": ({ body }) => {
    const parsed = z
      .object({ domain: z.string().trim().min(1).max(255) })
      .strict()
      .safeParse(body);
    if (!parsed.success) {
      return fail(400, "validation_error", "Invalid domain");
    }
    const domain = normalizeBlockedDomain(parsed.data.domain);
    if (!domain)
      return fail(400, "invalid_domain", "Enter a valid domain name");
    if (!state.blockedDomains.has(domain)) {
      if (
        (FAKE_BUILT_IN_BLOCKED_DOMAINS as readonly string[]).includes(domain)
      ) {
        return fail(
          409,
          "domain_built_in",
          "Built-in blocked domains can't be removed here"
        );
      }
      return fail(
        404,
        "domain_not_found",
        "This domain isn't on the blocked list"
      );
    }
    state.blockedDomains.delete(domain);
    return ok({ ok: true as const, domain });
  },
};

/** Klecx's `RESERVED_FOR_GROUP_MENTIONS` (lib/username.ts there), for the fake only. */
const RESERVED_GROUP_NAMES = [
  "all",
  "everyone",
  "here",
  "owner",
  "owners",
  "admins",
  "editor",
  "editors",
  "commenter",
  "commenters",
  "viewer",
  "viewers",
  "member",
  "members",
  "team",
  "group",
  "guest",
  "guests",
  "ai",
  "assistant",
  "moderator",
];

/** Step 4.2: apply an admin action to a fake person and record it like Klecx's `audit_logs`. */
function actOn(
  userId: string,
  claims: FakeContext["claims"],
  action: string,
  change: (detail: KlecxUserDetail) => unknown
): FakeResult {
  const u = state.users.get(userId);
  if (!u) return fail(404, "not_found", "User not found");
  const data = change(u.detail);
  u.audit.unshift({
    id: `fake-audit-${randomUUID().slice(0, 12)}`,
    createdAt: new Date().toISOString(),
    action,
    actorType: "ADMIN",
    actorUserId: null,
    adminId: claims.sub,
    adminEmail: claims.email,
    targetId: userId,
    reason: claims.reason ?? null,
    ids: {},
  });
  return ok(data);
}

export const fakeKlecx = {
  /** Back to the initial state (every feature on, no queued failures). */
  reset() {
    state = freshState();
    resetFakeCredits(DEMO_USER_ID);
    resetFakeBillingEvents(DEMO_USER_ID);
    resetFakeMonitoring();
    resetFakeMetrics(DEMO_USER_ID, DEMO_DISPUTED_USER_ID);
    resetFakeAlerts();
    resetFakeJobs();
    resetFakeSpeechCache();
  },
  /** Step 6.2: seed or replace a plan-limit hit row in fake Klecx. */
  addLimitHit(
    input: Partial<FakeLimitHitRow> & { userId: string; kind: LimitKind }
  ) {
    return addFakeLimitHit(input);
  },
  /** Step 6.2: clear all plan-limit hit rows in fake Klecx. */
  clearLimitHits() {
    clearFakeLimitHits();
  },
  /** Step 6.2: override `GET /api/v1/admin/metrics` in tests (null = computed demo). */
  setMetricsOverride(override: KlecxMetrics | null) {
    setFakeMetricsOverride(override);
  },
  /** Step 6.3: an alert in the fake's inbox (defaults: an open warning). */
  addAlert(a: Partial<FakeAlert> & { id: string }) {
    return addFakeAlert(a);
  },
  /** Step 6.3: an alert as the fake has it now (with its state). */
  alert(id: string) {
    return fakeAlert(id);
  },
  /** Step 6.4: hold a job's lease (Run now answers SKIPPED) until `until`; null releases it. */
  setJobLease(job: string, until: Date | null) {
    setFakeJobLease(job, until);
  },
  /** Step 6.4: a job's runs in the fake, newest first. */
  jobRuns(job: string) {
    return fakeJobRuns(job);
  },
  /** Step 6.4: replace a job's history (newest first). */
  setJobRuns(job: string, runs: Parameters<typeof setFakeJobRuns>[1]) {
    setFakeJobRuns(job, runs);
  },
  /** Step 6.5: add or replace a read-aloud cache entry in the fake (never holds text). */
  addSpeechCacheEntry(e: Partial<FakeSpeechCacheEntry> & { key: string }) {
    return addFakeSpeechCacheEntry(e);
  },
  /** Step 6.5: inspect a read-aloud cache entry in the fake. */
  speechCacheEntry(key: string) {
    return fakeSpeechCacheEntry(key);
  },
  /** Step 5.3: a stored billing event in the fake (defaults: an unmatched `subscription.paid`). */
  addBillingEvent(e: Partial<FakeBillingEvent> & { id: string }) {
    return addFakeBillingEvent(e);
  },
  /** Step 5.3: a checkout a person started. */
  addCheckout(c: Partial<FakeCheckout> & { id: string; userId: string }) {
    addFakeCheckout(c);
  },
  /** Step 5.3: a billing event as the fake has it now. */
  billingEvent(id: string) {
    return fakeBillingEvent(id);
  },
  /** Step 3.5: set the AI monthly budget stored in fake Klecx. */
  setAiBudget(microUsd: number | null) {
    setFakeAiBudget(microUsd);
  },
  /** Step 3.5: read the AI monthly budget stored in fake Klecx. */
  aiBudget() {
    return fakeAiBudget();
  },
  /** Step 3.5: read monitoring thresholds stored in fake Klecx. */
  monitoringThresholds() {
    return fakeMonitoringThresholds();
  },
  /** Step 5.2: a person's credit balance in the fake (creates their credit account). */
  setCredits(userId: string, plan: number, topup = 0) {
    setFakeCredits(userId, plan, topup);
  },
  /** Step 5.2: a person's credit balance in the fake (null = no credit account). */
  credits(userId: string) {
    return fakeCreditsOf(userId);
  },
  /** The next answer is this error (after the token checks pass). */
  failNext(
    status: number,
    code = "internal_error",
    message = "Something went wrong"
  ) {
    state.failures.push({ status, code, message });
  },
  /** The next request never answers (until the client's timeout aborts it). */
  hangNext(count = 1) {
    state.hangs += count;
  },
  /** Serve another `meta` (null = the recorded one). */
  setMeta(meta: KlecxMeta | null) {
    state.meta = meta;
  },
  /** Mark a switch as disabled by `DISABLED_FEATURES` (or override its state) for tests. */
  setFeatureState(key: string, patch: Partial<KlecxFeatureState>) {
    const existing = state.features.get(key) ?? initialFeatureState(key);
    const next: KlecxFeatureState = { ...existing, ...patch, key };
    state.features.set(key, next);
  },
  /** Seed feature history entries (newest first) for tests. */
  seedFeatureHistory(entries: readonly KlecxFeatureHistoryEntry[]) {
    state.featureHistory = [...entries];
  },
  /** Override any Step 3.2 cost/usage response in tests. */
  setCostOverrides(overrides: FakeCostOverrides) {
    state.costOverrides = { ...state.costOverrides, ...overrides };
  },
  /** Step 3.4: the numbers `/costs/summary` answers for a month's range (other fields 0). */
  setCostMonth(month: string, values: Partial<FakeCostPeriod>) {
    state.costMonths.set(month, values);
  },
  /** Step 3.4: Klecx's stored bytes on a day (`/usage/snapshot`). */
  setStoredBytes(day: string, totalBytes: number) {
    state.storedBytes.set(day, totalBytes);
  },
  /** Adds a Klecx person (Step 4.1); missing fields get defaults. Returns its id. */
  addUser(
    input: {
      id?: string;
      detail?: Partial<KlecxUserDetail>;
      audit?: KlecxAuditEntry[];
      sessions?: KlecxSignInIps["items"];
    } = {}
  ): string {
    const id = input.id ?? `usr_${randomUUID().slice(0, 12)}`;
    state.users.set(id, {
      detail: { ...defaultUserDetail(id), ...input.detail, id },
      audit: input.audit ?? [],
      sessions: input.sessions ?? [],
    });
    return id;
  },
  /** Step 4.4: a person's data exports in the fake. */
  setExports(userId: string, exports: KlecxDataExport[], extraAllowed = false) {
    state.exports.set(userId, { exports, extraAllowed });
  },
  /** Step 4.4: the next view of this deletion shows a failed erase. */
  failErase(userId: string, code = "storage_unavailable") {
    state.deletionErrors.set(userId, { code, at: new Date().toISOString() });
  },
  /** Step 4.5: adds a support ticket; missing fields get defaults. Returns its id. */
  addTicket(input: Partial<FakeTicket> = {}): string {
    const id = input.id ?? `tkt_${randomUUID().slice(0, 12)}`;
    state.tickets.set(id, {
      id,
      topic: "general",
      status: "OPEN",
      createdAt: new Date().toISOString(),
      userId: null,
      email: `${id}@example.com`,
      message: "Test support request",
      diagnostics: null,
      screenshots: [],
      refund: null,
      ...input,
    });
    return id;
  },
  /** Step 5.1: adds a subscription (missing fields get defaults: ACTIVE Standard monthly). Returns its id. */
  addSubscription(
    input: Partial<FakeSubscription> & { userId: string }
  ): string {
    const id = input.id ?? `subr_${randomUUID().slice(0, 12)}`;
    const now = Date.now();
    const x: FakeSubscription = {
      id,
      plan: "STANDARD",
      interval: "month",
      status: "ACTIVE",
      currentPeriodStart: new Date(now - 5 * 86_400_000).toISOString(),
      currentPeriodEnd: new Date(now + 25 * 86_400_000).toISOString(),
      cancelAtPeriodEnd: false,
      providerCustomerId: `cust_${id}`,
      providerSubscriptionId: `sub_${id}`,
      lastEventAt: new Date(now - 5 * 86_400_000).toISOString(),
      createdAt: new Date(now - 35 * 86_400_000).toISOString(),
      updatedAt: new Date(now - 5 * 86_400_000).toISOString(),
      disputedAt: null,
      refund: {
        eligible: false,
        rule: null,
        creditsUsedPct: null,
        daysSincePayment: null,
        paymentNumber: 0,
        previousRefunds: 0,
        paidAt: null,
      },
      refundApprovals: [],
      ...input,
    };
    state.subscriptions.set(id, x);
    syncSubscriptionToUser(x);
    return id;
  },
  /** Step 5.5: seed a billing drift (tests); missing fields copy the subscription. */
  addBillingDrift(
    input: Partial<FakeBillingDrift> & {
      subscriptionId: string;
      reasons: string[];
      provider: FakeBillingDrift["provider"];
    }
  ): string {
    const x = state.subscriptions.get(input.subscriptionId);
    const now = new Date().toISOString();
    const d: FakeBillingDrift = {
      id: `drift_${randomUUID().slice(0, 12)}`,
      userId: x?.userId ?? DEMO_USER_ID,
      providerSubscriptionId: x?.providerSubscriptionId ?? "sub_unknown",
      local: {
        status: x?.status ?? "ACTIVE",
        plan: x?.plan ?? "STANDARD",
        interval: x?.interval ?? "month",
        cancelAtPeriodEnd: x?.cancelAtPeriodEnd ?? false,
        currentPeriodEnd: x?.currentPeriodEnd ?? null,
      },
      detectedAt: now,
      lastSeenAt: now,
      resolvedAt: null,
      resolution: null,
      resolvedByAdminId: null,
      resolveReason: null,
      ...input,
    };
    state.billingDrifts.set(d.id, d);
    return d.id;
  },
  /** Step 5.5: a billing drift as the fake holds it (tests). */
  billingDrift(id: string): FakeBillingDrift | undefined {
    return state.billingDrifts.get(id);
  },
  /** Step 5.1: a subscription as the fake holds it (tests). */
  subscription(id: string): FakeSubscription | undefined {
    return state.subscriptions.get(id);
  },
  /** Step 4.5: a ticket as the fake holds it (tests). */
  ticket(id: string): FakeTicket | undefined {
    return state.tickets.get(id);
  },
  /** Step 4.6: seed or replace a collaborator-limit grace period (tests). */
  setMemberLimitGrace(
    input: Partial<FakeMemberLimitGrace> & { ownerId: string }
  ): FakeMemberLimitGrace {
    const entry: FakeMemberLimitGrace = {
      id: input.id ?? `mlg_${randomUUID().slice(0, 12)}`,
      ownerId: input.ownerId,
      ownerName:
        input.ownerName !== undefined ? input.ownerName : "Over-limit Owner",
      ownerEmail: input.ownerEmail ?? `${input.ownerId}@example.com`,
      plan: input.plan ?? "FREE",
      collaborators: input.collaborators ?? 3,
      limit: input.limit ?? 1,
      currentLimit: input.currentLimit ?? input.limit ?? 1,
      suspendedMembersCount: input.suspendedMembersCount ?? 0,
      graceEndsAt:
        input.graceEndsAt ??
        new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      enforcedAt: input.enforcedAt ?? null,
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    state.memberLimitGraces.set(entry.ownerId, entry);
    return entry;
  },
  /** Step 4.6: remove all collaborator-limit grace periods in the fake (tests). */
  clearMemberLimitGraces() {
    state.memberLimitGraces.clear();
  },
  get requests(): readonly RecordedRequest[] {
    return state.requests;
  },
};

/** Like Klecx's `maskEmailForAdmin()`: `jane@gmail.com` → `j•••@g•••.com`. */
function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return "•••";
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  return `${email[0]}•••@${domain[0]}•••${dot > 0 ? domain.slice(dot) : ""}`;
}

function defaultUserDetail(id: string): KlecxUserDetail {
  const created = new Date(Date.now() - 30 * 86_400_000).toISOString();
  return {
    id,
    createdAt: created,
    pii: true,
    profile: {
      name: "Test Person",
      email: `${id}@example.com`,
      emailMasked: false,
      username: id.toLowerCase().replace(/[^a-z0-9]/g, ""),
    },
    account: {
      emailVerified: true,
      role: "USER",
      lastSignInAt: created,
      activeSessions: 1,
    },
    state: {
      deletedAt: null,
      deletion: null,
      suspendedAt: null,
      suspendedReason: null,
      creditsFrozenAt: null,
      creditsFrozenReason: null,
      twoFactorEnabled: false,
      twoFactorLockedUntil: null,
      usernameChangeCount: 1,
    },
    signInMethods: ["credential"],
    subscription: null,
    effectivePlan: "FREE",
    generationBlocked: false,
    credits: {
      planBalance: 100,
      topupBalance: 0,
      total: 100,
      allowancePlan: "FREE",
      allowanceKey: null,
    },
    counts: {
      ownedWorkspaces: 0,
      ownedProjects: 0,
      workspaceMemberships: 0,
      projectMemberships: 0,
      collaborators: 0,
      collaboratorLimit: 0,
      supportTickets: 0,
      dataExports: 0,
    },
    collaboratorGrace: null,
    recentAudit: [],
  };
}

/** The recorded `meta` (Klecx's real answer at the commit in `recordedFrom`). */
export function recordedKlecxMeta(): KlecxMeta {
  return klecxMetaSchema.parse(recorded.meta);
}

const claimsSchema = z.object({
  sub: z.string().min(1).max(128),
  email: z.string().min(3).max(320),
  perms: z.array(z.string().min(1).max(64)).max(200),
  jti: z.string().min(16).max(128),
  iat: z.number().int(),
  exp: z.number().int(),
  htm: z.string(),
  htu: z.string(),
  bh: z.string().optional(),
  rid: z.string().max(128).optional(),
  reason: z.string().max(500).optional(),
  ipSubject: z.string().max(128).optional(),
  approvalId: z.string().max(128).optional(),
  credits: z
    .object({
      limit: z.number().int().nullable(),
      dailyLimit: z.number().int().nullable(),
      approvedDelta: z.number().int().optional(),
    })
    .optional(),
});

function json(status: number, payload: unknown, requestId: string): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json", "x-request-id": requestId },
  });
}

function error(
  status: number,
  code: string,
  message: string,
  requestId: string,
  details?: unknown
) {
  return json(
    status,
    {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
        requestId,
      },
    },
    requestId
  );
}

/** A `fetch` that answers like Klecx's admin API. */
export async function fakeKlecxFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const config = getKlecxConfig();
  if (!config || config.mode !== "fake")
    throw new TypeError("fake Klecx: KLECX_FAKE isn't on");
  const url = new URL(input);
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  const requestId = headers.get("x-request-id") ?? randomUUID();
  const rawBody = typeof init.body === "string" ? init.body : "";
  const record: RecordedRequest = {
    method,
    path: `${url.pathname}${url.search}`,
    idempotencyKey: headers.get("idempotency-key"),
    requestId: headers.get("x-request-id"),
    claims: null,
    status: 0,
    rawBody,
  };
  state.requests.push(record);
  const answer = (res: Response) => {
    record.status = res.status;
    return res;
  };

  if (state.hangs > 0) {
    state.hangs -= 1;
    return new Promise<Response>((_, reject) => {
      const signal = init.signal;
      if (!signal) return;
      const abort = () =>
        reject(signal.reason ?? new DOMException("aborted", "AbortError"));
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    });
  }

  const meta = state.meta ?? recordedKlecxMeta();
  const route = meta.routes.find(
    (r) => r.method === method && patternToRegExp(r.path).test(url.pathname)
  );
  if (!route) return answer(error(404, "not_found", "Not found", requestId));

  // ── The token, checked like Klecx's verifyAdminToken() ──────────────────
  const invalid = () =>
    answer(error(401, "admin_token_invalid", "Admin token invalid", requestId));
  const auth = headers.get("authorization") ?? "";
  if (!auth.startsWith(`${TOKEN_SCHEME} `)) return invalid();
  let claims: z.infer<typeof claimsSchema>;
  let rawClaims: Record<string, unknown>;
  try {
    const { payload, protectedHeader } = await jwtVerify(
      auth.slice(TOKEN_SCHEME.length + 1),
      config.publicKey,
      {
        algorithms: ["EdDSA"],
        issuer: TOKEN_ISSUER,
        audience: config.audience,
        clockTolerance: 30,
        requiredClaims: ["iat", "exp", "jti", "sub"],
      }
    );
    if (protectedHeader.kid !== config.keyId) return invalid();
    claims = claimsSchema.parse(payload);
    rawClaims = payload;
  } catch {
    return invalid();
  }
  if (claims.exp - claims.iat > TOKEN_LIFETIME_S) return invalid();
  if (claims.htm !== method || claims.htu !== `${url.pathname}${url.search}`)
    return invalid();
  const isRead = method === "GET" || method === "HEAD";
  if (
    (!isRead || claims.bh !== undefined || rawBody.length > 0) &&
    claims.bh !== bodyHash(rawBody)
  )
    return invalid();
  const now = Date.now();
  for (const [k, until] of state.jtis) if (until <= now) state.jtis.delete(k);
  if (state.jtis.has(claims.jti)) return invalid();
  state.jtis.set(claims.jti, now + 120_000);
  record.claims = rawClaims;

  if (route.permission && !claims.perms.includes(route.permission)) {
    return answer(
      error(
        403,
        "admin_permission_missing",
        "Missing admin permission",
        requestId,
        { permission: route.permission }
      )
    );
  }

  const failure = state.failures.shift();
  if (failure)
    return answer(
      error(failure.status, failure.code, failure.message, requestId)
    );

  const handler = FAKE_ROUTES[`${method} ${route.path}`];
  if (!handler) {
    return answer(
      error(
        501,
        "not_in_fake",
        `The fake Klecx doesn't implement ${method} ${route.path} yet`,
        requestId
      )
    );
  }
  let body: unknown;
  if (rawBody) {
    try {
      body = JSON.parse(rawBody);
    } catch {
      return answer(error(400, "bad_request", "Malformed JSON", requestId));
    }
  }
  const values = patternToRegExp(route.path).exec(url.pathname)!.slice(1);
  const names = route.path
    .split("/")
    .filter((seg) => seg.startsWith(":"))
    .map((seg) => seg.slice(1));
  const params = Object.fromEntries(
    names.map((n, i) => [n, decodeURIComponent(values[i] ?? "")])
  );
  const result = await handler({
    params,
    query: url.searchParams,
    body,
    claims,
    meta,
    audience: config.audience,
    idempotencyKey: headers.get("idempotency-key"),
  });
  return answer(
    "error" in result
      ? error(
          result.status,
          result.error.code,
          result.error.message,
          requestId,
          result.error.details
        )
      : json(result.status, { data: result.data }, requestId)
  );
}
