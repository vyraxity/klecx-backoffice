#!/usr/bin/env node
// Moves the Owner role without the Owner (guide A3 and Step 7.3,
// docs/runbook.md "The Owner is permanently unreachable"). Ownership normally
// moves only by transfer (Admins → the person → Transfer ownership, both sides
// with a code). This script is for when the Owner can never do that again, and
// is run by whoever controls the environment, with that environment's
// DATABASE_URL, after the company has decided who takes over:
//
//   node scripts/recover-ownership.mjs --to admin@example.com --reason "Owner left the company; decided by …"
//   (prints what it would do; add --apply to do it)
//
// The new Owner must be an active staff member with the Admin role and
// two-factor set up. In one transaction, like an accepted transfer: the
// previous Owner loses the Owner role and gets the Admin role, the new Owner
// gets the Owner role (and loses the Admin role, which the Owner doesn't
// need), pending ownership offers are cancelled, and every session of the
// previous Owner ends. The new Owner can then disable the previous Owner's
// account in the console. Written to admin_audit_log as
// `ownership.recovered` with no staff member (adminId null).
//
// Reads .env.local / .env like the Prisma CLI.
import { parseArgs } from "node:util";
import { config as loadEnv } from "dotenv";
import pg from "pg";
import { pgConnectionString } from "../lib/db/pg-connection-string.mjs";
import { uuidv7 } from "./lib/uuidv7.mjs";

loadEnv({ path: [".env.local", ".env"], quiet: true });

const USAGE =
  'Usage: node scripts/recover-ownership.mjs --to admin@example.com --reason "why, and who decided" [--apply]';

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

let values;
try {
  ({ values } = parseArgs({
    options: {
      to: { type: "string" },
      reason: { type: "string" },
      apply: { type: "boolean", default: false },
    },
  }));
} catch (err) {
  fail(`${err.message}\n${USAGE}`);
}
const to = (values.to ?? "").trim().toLowerCase();
const reason = (values.reason ?? "").trim();
if (!to) fail(USAGE);
if (reason.length < 3 || reason.length > 500) fail(`--reason needs 3–500 characters.\n${USAGE}`);

const { DATABASE_URL, DIRECT_URL, APP_ENV } = process.env;
if (!DATABASE_URL && !DIRECT_URL) fail("DATABASE_URL is not set (the backoffice's database for this environment).");

const client = new pg.Client({ connectionString: pgConnectionString(DIRECT_URL || DATABASE_URL) });
await client.connect();
try {
  await client.query("BEGIN");
  // The same lock as invitations, transfers and the bootstrap script.
  await client.query("SELECT pg_advisory_xact_lock(hashtext('backoffice:owner'))");
  const next = (
    await client.query(
      `SELECT a.id, a.status, a.two_factor_enabled,
              EXISTS (SELECT 1 FROM admin_roles r WHERE r.admin_id = a.id AND r.role_id = 'admin') AS is_admin,
              EXISTS (SELECT 1 FROM admin_roles r WHERE r.admin_id = a.id AND r.role_id = 'owner') AS is_owner
         FROM admins a WHERE a.email = $1`,
      [to]
    )
  ).rows[0];
  if (!next) fail(`No staff account has the email ${to}.`);
  if (next.is_owner) fail(`${to} is already the Owner.`);
  if (next.status !== "ACTIVE") fail(`${to} isn't active (${next.status}).`);
  if (!next.is_admin) fail(`${to} doesn't have the Admin role: only an Admin can become the Owner.`);
  if (!next.two_factor_enabled) fail(`${to} hasn't set up two-factor yet.`);

  const previous = (
    await client.query(
      `SELECT a.id, a.email FROM admin_roles r JOIN admins a ON a.id = r.admin_id WHERE r.role_id = 'owner'`
    )
  ).rows[0];
  const from = previous ? previous.email : "(nobody holds the Owner role)";

  if (!values.apply) {
    await client.query("ROLLBACK");
    console.log(`Would move the Owner role on ${APP_ENV || "this environment"}:`);
    console.log(`  from ${from}${previous ? " (becomes an Admin, signed out everywhere)" : ""}`);
    console.log(`  to   ${to}`);
    console.log("Run again with --apply to do it.");
    process.exit(0);
  }

  let sessionsEnded = 0;
  if (previous) {
    await client.query("DELETE FROM admin_roles WHERE admin_id = $1 AND role_id = 'owner'", [previous.id]);
    await client.query(
      `INSERT INTO admin_roles (admin_id, role_id, granted_by_id) VALUES ($1, 'admin', NULL)
       ON CONFLICT (admin_id, role_id) DO NOTHING`,
      [previous.id]
    );
    sessionsEnded = (await client.query("DELETE FROM sessions WHERE admin_id = $1", [previous.id])).rowCount;
    await client.query("DELETE FROM verifications WHERE value = $1 AND identifier LIKE 'trust-device-%'", [
      previous.id,
    ]);
  }
  await client.query("INSERT INTO admin_roles (admin_id, role_id, granted_by_id) VALUES ($1, 'owner', NULL)", [
    next.id,
  ]);
  await client.query("DELETE FROM admin_roles WHERE admin_id = $1 AND role_id = 'admin'", [next.id]);
  const cancelled = await client.query(
    "UPDATE ownership_transfers SET status = 'CANCELED', decided_at = now() WHERE status = 'PENDING'"
  );
  await client.query(
    `INSERT INTO admin_audit_log (id, admin_id, action, permission, target_type, target_id, reason, metadata, result)
     VALUES ($1, NULL, 'ownership.recovered', NULL, 'admin', $2, $3, $4, 'ok')`,
    [
      uuidv7(),
      next.id,
      reason,
      JSON.stringify({
        by: "script",
        fromId: previous?.id ?? null,
        toId: next.id,
        sessionsEnded,
        offersCancelled: cancelled.rowCount,
      }),
    ]
  );
  await client.query("COMMIT");
  console.log(`✓ ${to} is now the Owner${previous ? `; ${from} is an Admin and was signed out everywhere` : ""}.`);
  console.log("  The new Owner can disable the previous Owner's account in Admins if they won't be back.");
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  fail(`Could not move ownership: ${err.message}`);
} finally {
  await client.end();
}
