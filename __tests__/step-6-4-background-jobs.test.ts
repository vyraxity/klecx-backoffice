import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import { klecxTimeoutFor, KLECX_LONG_TIMEOUT_MS, KLECX_TIMEOUT_MS } from "@/server/klecx/client";
import { jobProblems, listJobRuns, listJobs, runJobNow, RUN_NOW_TIMEOUT_MS } from "@/server/services/jobs";
import { findKlecxRoute } from "@/lib/klecx/routes";
import { navFor } from "@/lib/permissions/nav";
import { ROUTE_PERMISSIONS } from "@/lib/permissions/routes";
import { formatCounts, formatDuration, JOB_DESCRIPTIONS } from "@/lib/jobs/catalog";
import { FAKE_JOB_SCHEDULES } from "@/server/klecx/fake-jobs";

/**
 * Guide Step 6.4 — Operations → Jobs, against the fake Klecx (its seeded
 * history: `purge-speech-cache` failed, `refresh-credit-periods` overdue,
 * `send-emails` never run).
 */

const saved = { ...process.env };
beforeAll(() => {
  process.env.KLECX_FAKE = "true";
  resetEnvForTests();
});
afterAll(async () => {
  process.env = saved;
  resetEnvForTests();
  await db.$disconnect();
});
beforeEach(async () => {
  await resetDb();
  fakeKlecx.reset();
});

describe("Step 6.4 — routes and navigation", () => {
  it("lists the three Klecx routes with their permissions", () => {
    expect(findKlecxRoute("GET", "/api/v1/admin/jobs")?.permission).toBe("jobs.read");
    expect(findKlecxRoute("GET", "/api/v1/admin/jobs/prune-job-runs/runs")?.permission).toBe("jobs.read");
    expect(findKlecxRoute("POST", "/api/v1/admin/jobs/prune-job-runs/run")?.permission).toBe("jobs.run");
  });

  it("the pages need jobs.read and show in Operations only with it", () => {
    expect(ROUTE_PERMISSIONS["/operations/jobs"]).toBe("jobs.read");
    expect(ROUTE_PERMISSIONS["/operations/jobs/[job]"]).toBe("jobs.read");
    const jobs = (perms: string[]) =>
      navFor(perms).find((g) => g.group === "Operations")?.items.some((i) => i.href === "/operations/jobs") ?? false;
    expect(jobs(["jobs.read"])).toBe(true);
    expect(jobs(["features.read"])).toBe(false);
  });

  it("every Klecx job has a description", () => {
    for (const job of Object.keys(FAKE_JOB_SCHEDULES)) expect(JOB_DESCRIPTIONS[job]).toBeTruthy();
  });
});

describe("Step 6.4 — list and history", () => {
  it("lists every job with its state", async () => {
    const { actor } = await staff(["operations"]);
    const list = await listJobs(actor);
    expect(list.items).toHaveLength(Object.keys(FAKE_JOB_SCHEDULES).length);
    const by = (job: string) => list.items.find((j) => j.job === job)!;
    expect(by("purge-speech-cache")).toMatchObject({ state: "failed", failedLast24h: 1, lastRun: { errorCode: "partial_failure" } });
    expect(by("refresh-credit-periods").state).toBe("overdue");
    expect(by("send-emails")).toMatchObject({ state: "never_run", lastRun: null });
    expect(by("purge-deleted")).toMatchObject({ erasesData: true, state: "ok" });

    const problems = await jobProblems(actor);
    expect(problems.problems.map((j) => j.job).sort()).toEqual(["purge-speech-cache", "refresh-credit-periods"]);
  });

  it("a job's history, newest first, with a cursor", async () => {
    const { actor } = await staff(["operations"]);
    const first = await listJobRuns(actor, "purge-speech-cache");
    expect(first.items[0]).toMatchObject({ status: "FAILED" });
    expect(fakeKlecx.requests.at(-1)?.path).toBe("/api/v1/admin/jobs/purge-speech-cache/runs");
    await listJobRuns(actor, "purge-speech-cache", { cursor: first.items[1]!.id });
    expect(fakeKlecx.requests.at(-1)?.path).toBe(`/api/v1/admin/jobs/purge-speech-cache/runs?cursor=${first.items[1]!.id}`);
    await expect(listJobRuns(actor, "../meta")).rejects.toMatchObject({ code: "not_found" });
  });

  it("refused without jobs.read, before anything is sent (audited)", async () => {
    const { actor } = await staff(["billing"]);
    await expect(listJobs(actor)).rejects.toMatchObject({ code: "forbidden" });
    await expect(listJobRuns(actor, "prune-job-runs")).rejects.toMatchObject({ code: "forbidden" });
    expect(fakeKlecx.requests).toHaveLength(0);
    expect(await db.adminAuditLog.count({ where: { action: "job.listed", result: "refused" } })).toBe(1);
  });
});

describe("Step 6.4 — Run now", () => {
  it("runs the job: the new run shows in the history; audited with the reason signed into the token", async () => {
    const { actor } = await staff(["operations"], { stepUp: false });
    const r = await runJobNow(actor, { job: "prune-job-runs", reason: "check after the fix", idempotencyKey: "idem-1" });
    expect(r).toMatchObject({ status: "SUCCEEDED" });
    expect(r.message).toMatch(/^Done in 640 ms: deleted 0\.$/);
    const req = fakeKlecx.requests.at(-1)!;
    expect(req).toMatchObject({ method: "POST", path: "/api/v1/admin/jobs/prune-job-runs/run", idempotencyKey: "idem-1" });
    expect(req.claims?.reason).toBe("check after the fix");
    const history = await listJobRuns(actor, "prune-job-runs");
    expect(history.items[0]!.id).toBe(r.runId);
    const row = await db.adminAuditLog.findFirst({ where: { action: "job.run" } });
    expect(row).toMatchObject({ result: "ok", targetType: "job", targetId: "prune-job-runs", permission: "jobs.run" });
    expect(row?.metadata).toMatchObject({ job: "prune-job-runs", erasesData: false });
  });

  it("a retry with the same key answers the first run", async () => {
    const { actor } = await staff(["operations"]);
    const a = await runJobNow(actor, { job: "prune-job-runs", reason: "check after the fix", idempotencyKey: "idem-2" });
    const b = await runJobNow(actor, { job: "prune-job-runs", reason: "check after the fix", idempotencyKey: "idem-2" });
    expect(b.runId).toBe(a.runId);
    expect(b.message).toMatch(/didn't run again/);
    expect(fakeKlecx.jobRuns("prune-job-runs").filter((x) => x.id === a.runId)).toHaveLength(1);
  });

  it("says when another run holds the lease", async () => {
    const { actor } = await staff(["operations"]);
    fakeKlecx.setJobLease("rollup-costs", new Date(Date.now() + 60_000));
    expect((await listJobs(actor)).items.find((j) => j.job === "rollup-costs")?.state).toBe("running");
    const r = await runJobNow(actor, { job: "rollup-costs", reason: "check after the fix" });
    expect(r).toMatchObject({ status: "SKIPPED", runId: null });
    expect(r.message).toMatch(/in progress/);
  });

  it("jobs that erase data need step-up and the job's name typed back; Klecx gets `confirm`", async () => {
    const { actor: noStepUp } = await staff(["operations"], { stepUp: false });
    await expect(runJobNow(noStepUp, { job: "purge-deleted", reason: "after the restore window", confirm: "purge-deleted" })).rejects.toMatchObject({
      code: "step_up_required",
    });
    const { actor } = await staff(["operations"]);
    await expect(runJobNow(actor, { job: "delete-accounts", reason: "after the restore window", confirm: "delete" })).rejects.toMatchObject({
      code: "invalid",
    });
    expect(fakeKlecx.requests.filter((r) => r.method === "POST")).toHaveLength(0);

    const r = await runJobNow(actor, { job: "delete-accounts", reason: "after the restore window", confirm: "delete-accounts" });
    expect(r.status).toBe("SUCCEEDED");
    expect(JSON.parse(fakeKlecx.requests.at(-1)!.rawBody)).toEqual({ confirm: "delete-accounts" });
  });

  it("needs jobs.run and a reason; an unknown job is refused", async () => {
    const { actor: reader } = await staff(["support"]);
    await expect(runJobNow(reader, { job: "prune-job-runs", reason: "check after the fix" })).rejects.toMatchObject({ code: "forbidden" });
    expect(await db.adminAuditLog.count({ where: { action: "job.run", result: "refused" } })).toBe(1);
    const { actor } = await staff(["operations"]);
    await expect(runJobNow(actor, { job: "prune-job-runs", reason: "x" })).rejects.toMatchObject({ code: "invalid" });
    await expect(runJobNow(actor, { job: "no-such-job", reason: "check after the fix" })).rejects.toMatchObject({ code: "not_found" });
    expect(fakeKlecx.requests.filter((r) => r.method === "POST")).toHaveLength(0);
  });

  it("waits longer than other calls for the run", () => {
    expect(klecxTimeoutFor()).toBe(KLECX_TIMEOUT_MS);
    expect(klecxTimeoutFor(RUN_NOW_TIMEOUT_MS)).toBe(RUN_NOW_TIMEOUT_MS);
    expect(RUN_NOW_TIMEOUT_MS).toBeGreaterThan(KLECX_TIMEOUT_MS);
    expect(klecxTimeoutFor(10 * KLECX_LONG_TIMEOUT_MS)).toBe(KLECX_LONG_TIMEOUT_MS);
    expect(klecxTimeoutFor(1)).toBe(KLECX_TIMEOUT_MS);
  });
});

describe("Step 6.4 — formatting", () => {
  it("durations and counters", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(340)).toBe("340 ms");
    expect(formatDuration(1240)).toBe("1.2 s");
    expect(formatDuration(125_000)).toBe("2 min 5 s");
    expect(formatCounts([{ name: "deleted", value: 1200 }, { name: "configured", value: false }], true)).toBe(
      "deleted 1,200 · configured no · more to do"
    );
    expect(formatCounts([], false)).toBe("—");
  });
});
