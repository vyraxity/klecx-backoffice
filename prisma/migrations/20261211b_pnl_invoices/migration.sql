-- CreateEnum
CREATE TYPE "VendorCategory" AS ENUM ('ai', 'infrastructure', 'payments', 'other');

-- CreateEnum
CREATE TYPE "CostEntryKind" AS ENUM ('invoice', 'estimate', 'recurring');

-- CreateEnum
CREATE TYPE "CostEntrySource" AS ENUM ('manual', 'cloudinary_usage');

-- CreateTable
CREATE TABLE "vendors" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "VendorCategory" NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_entries" (
    "id" TEXT NOT NULL,
    "vendor_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "end_month" TEXT,
    "kind" "CostEntryKind" NOT NULL,
    "source" "CostEntrySource" NOT NULL DEFAULT 'manual',
    "amount_micro_usd" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "original_amount" TEXT,
    "note" TEXT,
    "created_by_id" TEXT,
    "removed_at" TIMESTAMP(3),
    "removed_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cost_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_settings" (
    "id" TEXT NOT NULL,
    "effective_from" TEXT NOT NULL,
    "creem_fee_basis_points" INTEGER NOT NULL,
    "creem_fee_fixed_micro_usd" BIGINT NOT NULL,
    "storage_micro_usd_per_gb" BIGINT,
    "cloudinary_micro_usd_per_credit" BIGINT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cost_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendor_budgets" (
    "id" TEXT NOT NULL,
    "vendor_id" TEXT NOT NULL,
    "effective_from" TEXT NOT NULL,
    "amount_micro_usd" BIGINT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vendor_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cloudinary_usage_daily" (
    "day" DATE NOT NULL,
    "plan" TEXT,
    "credits_used" DOUBLE PRECISION,
    "credits_limit" DOUBLE PRECISION,
    "storage_bytes" BIGINT,
    "bandwidth_bytes" BIGINT,
    "transformations" BIGINT,
    "objects" BIGINT,
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cloudinary_usage_daily_pkey" PRIMARY KEY ("day")
);

-- CreateIndex
CREATE UNIQUE INDEX "vendors_key_key" ON "vendors"("key");

-- CreateIndex
CREATE INDEX "cost_entries_vendor_id_month_idx" ON "cost_entries"("vendor_id", "month");

-- CreateIndex
CREATE INDEX "cost_entries_month_idx" ON "cost_entries"("month");

-- CreateIndex
CREATE UNIQUE INDEX "cost_settings_effective_from_key" ON "cost_settings"("effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "vendor_budgets_vendor_id_effective_from_key" ON "vendor_budgets"("vendor_id", "effective_from");

-- AddForeignKey
ALTER TABLE "cost_entries" ADD CONSTRAINT "cost_entries_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_budgets" ADD CONSTRAINT "vendor_budgets_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Seed the vendor list (guide Step 3.4). Ids equal keys.
INSERT INTO "vendors" ("id", "key", "name", "category", "sort_order") VALUES
  ('ai_provider', 'ai_provider', 'AI provider', 'ai', 10),
  ('cloudinary', 'cloudinary', 'Cloudinary (storage)', 'infrastructure', 20),
  ('resend', 'resend', 'Resend (email)', 'infrastructure', 30),
  ('vercel', 'vercel', 'Vercel (hosting)', 'infrastructure', 40),
  ('database', 'database', 'Database', 'infrastructure', 50),
  ('upstash', 'upstash', 'Upstash (Redis)', 'infrastructure', 60),
  ('sentry', 'sentry', 'Sentry (monitoring)', 'infrastructure', 70),
  ('domains', 'domains', 'Domains', 'infrastructure', 80),
  ('creem_fees', 'creem_fees', 'Creem (payment fees)', 'payments', 90),
  ('other', 'other', 'Other', 'other', 100);

-- Months are yyyy-mm; amounts are never negative.
ALTER TABLE "cost_entries" ADD CONSTRAINT "cost_entries_month_check" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "cost_entries" ADD CONSTRAINT "cost_entries_end_month_check" CHECK ("end_month" IS NULL OR ("kind" = 'recurring' AND "end_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND "end_month" >= "month"));
ALTER TABLE "cost_entries" ADD CONSTRAINT "cost_entries_amount_check" CHECK ("amount_micro_usd" >= 0);
-- One Cloudinary usage estimate per month (the job updates it).
CREATE UNIQUE INDEX "cost_entries_cloudinary_usage_month_key" ON "cost_entries" ("month") WHERE "source" = 'cloudinary_usage' AND "removed_at" IS NULL;
