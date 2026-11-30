// Runs `prisma migrate deploy` as part of `npm run build` (adapted from Klecx).
//
// - Vercel production builds (`main`) and the `dev` branch's preview build
//   migrate their own database.
// - Other preview builds (unmerged PRs) skip it: they use the preview database
//   too, and an unmerged PR's migration must not reach it.
// - Local and CI builds migrate the database in DATABASE_URL.
// A P1002 (migration lock held by another build) is retried a few times.
import { spawnSync } from "node:child_process";

const vercelEnv = process.env.VERCEL_ENV;
const branch = process.env.VERCEL_GIT_COMMIT_REF;
if (vercelEnv === "preview" && branch !== "dev") {
  console.log(`[migrate] Preview build of "${branch}": skipping \`prisma migrate deploy\` (only dev migrates).`);
  process.exit(0);
}

const ATTEMPTS = 4;
const WAIT_MS = 20_000;

for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
  const result = spawnSync("npx", ["prisma", "migrate", "deploy"], {
    encoding: "utf8",
    stdio: ["inherit", "pipe", "pipe"],
  });
  process.stdout.write(result.stdout ?? "");
  process.stderr.write(result.stderr ?? "");
  if (result.status === 0) process.exit(0);

  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  const lockTimeout = output.includes("P1002") || output.includes("pg_advisory_lock");
  if (!lockTimeout || attempt === ATTEMPTS) process.exit(result.status ?? 1);

  console.log(`[migrate] Migration lock busy (attempt ${attempt}/${ATTEMPTS}); retrying in ${WAIT_MS / 1000} s.`);
  await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
}
