import {
  isPermission,
  PERMISSIONS,
  type Permission,
} from "@/lib/permissions/catalog";
import type { KlecxMeta } from "@/lib/schemas/klecx/meta";
import { KLECX_ROUTES } from "@/lib/klecx/routes";

/**
 * The contract between this backoffice and a Klecx (guide A3, Step 2.2), checked
 * against Klecx's `GET /api/v1/admin/meta`:
 *
 * 1. every permission Klecx knows, and every permission a Klecx admin route
 *    needs, is in the catalog (`lib/permissions/catalog.ts`): otherwise no
 *    backoffice role could ever be given it;
 * 2. every Klecx route this backoffice calls (`KLECX_ROUTES`) is served, with
 *    the same permission;
 * 3. Klecx is the environment this backoffice manages (its audience).
 *
 * Permissions the catalog has and Klecx doesn't know yet are not a failure (a
 * new permission goes into the catalog first, then into Klecx); they are listed.
 */
export type ContractResult = {
  ok: boolean;
  problems: string[];
  /** Catalog permissions Klecx doesn't list yet (information only). */
  notYetInKlecx: Permission[];
};

export function checkKlecxContract(
  meta: KlecxMeta,
  opts: { expectedAudience?: string } = {}
): ContractResult {
  const problems: string[] = [];

  for (const p of new Set(meta.permissions)) {
    if (!isPermission(p))
      problems.push(
        `Klecx knows the permission "${p}", which the backoffice catalog doesn't have.`
      );
  }
  for (const r of meta.routes) {
    if (r.permission !== null && !isPermission(r.permission)) {
      problems.push(
        `Klecx's ${r.method} ${r.path} needs "${r.permission}", which the backoffice catalog doesn't have.`
      );
    }
  }

  for (const used of KLECX_ROUTES) {
    const served = meta.routes.find(
      (r) => r.method === used.method && r.path === used.path
    );
    if (!served) {
      problems.push(
        `Klecx doesn't serve ${used.method} ${used.path}, which the backoffice calls.`
      );
    } else if (served.permission !== used.permission) {
      problems.push(
        `Klecx's ${used.method} ${used.path} needs ${served.permission ? `"${served.permission}"` : "any valid token"}; the backoffice expects ${used.permission ? `"${used.permission}"` : "any valid token"}.`
      );
    }
  }

  if (opts.expectedAudience && meta.environment !== opts.expectedAudience) {
    problems.push(
      `Klecx says it is "${meta.environment}", but this backoffice manages "${opts.expectedAudience}" (check BACKOFFICE_AUDIENCE in Klecx and KLECX_API_URL here).`
    );
  }

  const known = new Set(meta.permissions);
  const notYetInKlecx = PERMISSIONS.map((p) => p.key).filter(
    (k) => !known.has(k)
  );
  return { ok: problems.length === 0, problems, notYetInKlecx };
}
