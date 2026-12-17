import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import { klecxFor } from "@/server/klecx/client";
import {
  BLOCKED_DOMAIN_REASON_MAX,
  BLOCKED_DOMAIN_REASON_MIN,
  normalizeBlockedDomain,
} from "@/lib/people/blocked-domains";
import {
  klecxBlockedDomainListSchema,
  klecxBlockedDomainSchema,
  klecxRemoveBlockedDomainSchema,
  type KlecxBlockedDomain,
} from "@/lib/schemas/klecx/blocked-domains";

/**
 * People → Blocked domains (guide Step 4.7, `ADMIN_CONSOLE.md` §10):
 * manage the runtime list of sign-up email domains Klecx refuses alongside its
 * built-in throwaway-inbox list. All operations require `signups.manage`,
 * writes require a reason (3–500 characters) and an idempotency key, and
 * `klecxFor(actor)` audits every write here while Klecx audits it in `audit_logs`.
 */

export type BlockedDomainRow = KlecxBlockedDomain & {
  /** Resolved from this backoffice database when `addedByAdminId` matches a staff account. */
  addedByName: string | null;
  addedByEmail: string | null;
};

export type BlockedDomainsView = {
  items: BlockedDomainRow[];
  builtIn: string[];
};

function cleanReason(reason: unknown): string {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (
    r.length < BLOCKED_DOMAIN_REASON_MIN ||
    r.length > BLOCKED_DOMAIN_REASON_MAX
  ) {
    throw new Refused(
      "invalid",
      `Give a reason between ${BLOCKED_DOMAIN_REASON_MIN} and ${BLOCKED_DOMAIN_REASON_MAX} characters.`
    );
  }
  return r;
}

function cleanDomain(raw: unknown): string {
  const domain =
    typeof raw === "string" ? normalizeBlockedDomain(raw) : null;
  if (!domain) {
    throw new Refused(
      "invalid",
      "Enter a valid domain name (for example example.com), not a full email address."
    );
  }
  return domain;
}

export async function listBlockedDomains(
  actor: Actor
): Promise<BlockedDomainsView> {
  await authorize(actor, "signups.manage", {
    action: "blocked_domains.listed",
  });
  const klecx = await klecxFor(actor);
  const res = await klecx.get(
    "/api/v1/admin/blocked-domains",
    klecxBlockedDomainListSchema
  );

  const adminIds = Array.from(
    new Set(
      res.items
        .map((i) => i.addedByAdminId)
        .filter((id): id is string => Boolean(id))
    )
  );
  const staff =
    adminIds.length > 0
      ? await db.admin.findMany({
          where: { id: { in: adminIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
  const byId = new Map(staff.map((a) => [a.id, a]));

  return {
    items: res.items.map((item) => {
      const admin = item.addedByAdminId
        ? byId.get(item.addedByAdminId)
        : undefined;
      return {
        ...item,
        addedByName: admin?.name ?? null,
        addedByEmail: admin?.email ?? null,
      };
    }),
    builtIn: res.builtIn,
  };
}

export type AddBlockedDomainRequest = {
  domain: string;
  reason: string;
  idempotencyKey?: string;
};

export async function addBlockedDomain(
  actor: Actor,
  req: AddBlockedDomainRequest
): Promise<{ domain: string; message: string }> {
  const rawDomain = typeof req.domain === "string" ? req.domain.trim() : "";
  await authorize(actor, "signups.manage", {
    action: "blocked_domain.added",
    targetType: "blocked_domain",
    targetId: normalizeBlockedDomain(rawDomain) ?? rawDomain.slice(0, 128),
  });
  const domain = cleanDomain(req.domain);
  const reason = cleanReason(req.reason);

  const klecx = await klecxFor(actor);
  const created = await klecx.post(
    "/api/v1/admin/blocked-domains",
    { domain, reason },
    klecxBlockedDomainSchema,
    {
      idempotencyKey: req.idempotencyKey?.trim() || randomUUID(),
      reason,
      audit: {
        action: "blocked_domain.added",
        targetType: "blocked_domain",
        targetId: domain,
      },
    }
  );
  return {
    domain: created.domain,
    message: `Blocked ${created.domain}. New sign-ups from it will be refused within 60 seconds.`,
  };
}

export type RemoveBlockedDomainRequest = {
  domain: string;
  reason: string;
  idempotencyKey?: string;
};

export async function removeBlockedDomain(
  actor: Actor,
  req: RemoveBlockedDomainRequest
): Promise<{ domain: string; message: string }> {
  const rawDomain = typeof req.domain === "string" ? req.domain.trim() : "";
  await authorize(actor, "signups.manage", {
    action: "blocked_domain.removed",
    targetType: "blocked_domain",
    targetId: normalizeBlockedDomain(rawDomain) ?? rawDomain.slice(0, 128),
  });
  const domain = cleanDomain(req.domain);
  const reason = cleanReason(req.reason);

  const klecx = await klecxFor(actor);
  const removed = await klecx.request(
    "DELETE",
    "/api/v1/admin/blocked-domains",
    klecxRemoveBlockedDomainSchema,
    {
      body: { domain },
      write: {
        idempotencyKey: req.idempotencyKey?.trim() || randomUUID(),
        reason,
        audit: {
          action: "blocked_domain.removed",
          targetType: "blocked_domain",
          targetId: domain,
        },
      },
    }
  );
  return {
    domain: removed.data.domain,
    message: `Removed ${removed.data.domain}. Sign-ups from it will be allowed within 60 seconds.`,
  };
}
