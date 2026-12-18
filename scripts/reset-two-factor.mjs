#!/usr/bin/env node
// Resets one staff member's two-factor from the server side (guide Step 7.3,
// docs/runbook.md "Lost phone"). It exists for the one case the console can't
// handle: the **Owner** lost their authenticator and their backup codes
// (nobody can act on the Owner's account in the console), or nobody else with
// `admins.manage` can sign in. Everyone else is reset from Admins → the person
// → "Reset two-factor".
//
// Run it only after checking who is asking (a call, not only an email), with
// that environment's DATABASE_URL, by whoever controls the environment:
//
//   node scripts/reset-two-factor.mjs --email owner@example.com --reason "Lost phone, checked by call"
//   (prints what it would do; add --apply to do it)
//
// It removes the two-factor secret and backup codes, ends every session and
// forgets the remembered devices; the password stays. The next sign-in with
// the password goes to the two-factor setup page. Written to admin_audit_log
// as `admin.two_factor_reset` with no staff member (adminId null) and
// metadata `{ by: "script" }`.
//
// Same effect as `resetAdminTwoFactor()` in server/services/admins.ts (this
// script runs without the app's TypeScript, so it repeats it; the tests run
// both). Reads .env.local / .env like the Prisma CLI.
import { parseArgs } from "node:util";
import { config as loadEnv } from "dotenv";
import pg from "pg";
import { pgConnectionString } from "../lib/db/pg-connection-string.mjs";
import { uuidv7 } from "./lib/uuidv7.mjs";

loadEnv({ path: [".env.local", ".env"], quiet: true });

const USAGE =
  'Usage: node scripts/reset-two-factor.mjs --email person@example.com --reason "why, and how you checked who asked" [--apply]';

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

let values;
try {
  ({ values } = parseArgs({
    options: {
      email: { type: "string" },
      reason: { type: "string" },
      apply: { type: "boolean", default: false },
    },
  }));
} catch (err) {
  fail(`${err.message}\n${USAGE}`);
}
const email = (values.email ?? "").trim().toLowerCase();
const reason = (values.reason ?? "").trim();
if (!email) fail(USAGE);
if (reason.length < 3 || reason.length > 500) fail(`--reason needs 3–500 characters.\n${USAGE}`);

const { DATABASE_URL, DIRECT_URL, APP_ENV } = process.env;
if (!DATABASE_URL && !DIRECT_URL) fail("DATABASE_URL is not set (the backoffice's database for this environment).");

const client = new pg.Client({ connectionString: pgConnectionString(DIRECT_URL || DATABASE_URL) });
await client.connect();
try {
  await client.query("BEGIN");
  const found = await client.query(
    `SELECT a.id, a.status, a.two_factor_enabled,
            EXISTS (SELECT 1 FROM admin_roles r WHERE r.admin_id = a.id AND r.role_id = 'owner') AS is_owner
       FROM admins a WHERE a.email = $1 FOR UPDATE`,
    [email]
  );
  const admin = found.rows[0];
  if (!admin) fail(`No staff account has the email ${email}.`);
  if (admin.status !== "ACTIVE") fail(`${email} isn't active (${admin.status}).`);
  if (!admin.two_factor_enabled) fail(`${email} has no two-factor set up: they set it up at their next sign-in.`);

  const who = `${email}${admin.is_owner ? " (the Owner)" : ""} on ${APP_ENV || "this environment"}`;
  if (!values.apply) {
    await client.query("ROLLBACK");
    console.log(`Would reset the two-factor of ${who}: remove the authenticator and backup codes,`);
    console.log("end every session and forget remembered devices. The password stays.");
    console.log("Run again with --apply to do it.");
    process.exit(0);
  }

  await client.query("DELETE FROM two_factors WHERE admin_id = $1", [admin.id]);
  await client.query("UPDATE admins SET two_factor_enabled = false, updated_at = now() WHERE id = $1", [admin.id]);
  const sessions = await client.query("DELETE FROM sessions WHERE admin_id = $1", [admin.id]);
  await client.query("DELETE FROM verifications WHERE value = $1 AND identifier LIKE 'trust-device-%'", [admin.id]);
  await client.query(
    `INSERT INTO admin_audit_log (id, admin_id, action, permission, target_type, target_id, reason, metadata, result)
     VALUES ($1, NULL, 'admin.two_factor_reset', NULL, 'admin', $2, $3, $4, 'ok')`,
    [uuidv7(), admin.id, reason, JSON.stringify({ by: "script", sessionsEnded: sessions.rowCount })]
  );
  await client.query("COMMIT");
  console.log(`✓ Two-factor reset for ${who}; ${sessions.rowCount} session(s) ended.`);
  console.log("  They sign in with their password and set up two-factor again (new backup codes).");
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  fail(`Could not reset two-factor: ${err.message}`);
} finally {
  await client.end();
}
