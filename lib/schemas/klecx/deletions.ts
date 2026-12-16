import { z } from "zod";

/**
 * Step 4.4 — Klecx's answers for deletions and data exports (mirrors of
 * `lib/schemas/admin/responses.ts` in Klecx). Ids, dates, sizes, counts and
 * error codes only: no emails, file names or links.
 */
const iso = z.string();

export const DELETION_STATUSES = ["pending", "purged", "failed"] as const;
export type DeletionStatus = (typeof DELETION_STATUSES)[number];

export const klecxDeletionSchema = z.object({
  userId: z.string(),
  status: z.enum(DELETION_STATUSES),
  requestedAt: iso,
  purgeAfter: iso,
  purgedAt: iso.nullable(),
  lastErrorCode: z.string().nullable(),
  lastAttemptAt: iso.nullable(),
});
export type KlecxDeletion = z.infer<typeof klecxDeletionSchema>;

/** `GET /deletions?status&cursor`. */
export const klecxDeletionListSchema = z.object({
  items: z.array(klecxDeletionSchema),
  nextCursor: z.string().nullable(),
});
export type KlecxDeletionList = z.infer<typeof klecxDeletionListSchema>;

/** `POST /users/:id/restore`. */
export const klecxRestoreAccountSchema = z.object({ restored: z.literal(true) });

/** `POST /users/:id/purge-deleted`. */
export const klecxPurgeSchema = z.object({ purged: z.boolean() });

/** `GET /users/purged?since&cursor`. */
export const klecxPurgedUsersSchema = z.object({
  items: z.array(z.object({ id: z.string(), purgedAt: iso })),
  nextCursor: z.string().nullable(),
});

export const klecxDataExportSchema = z.object({
  id: z.string(),
  status: z.enum(["PENDING", "READY", "FAILED", "EXPIRED"]),
  bytes: z.number().nullable(),
  filesIncluded: z.number(),
  filesSkipped: z.number(),
  errorCode: z.string().nullable(),
  createdAt: iso,
  finishedAt: iso.nullable(),
  expiresAt: iso.nullable(),
});
export type KlecxDataExport = z.infer<typeof klecxDataExportSchema>;

/** `GET /users/:id/exports`. */
export const klecxUserExportsSchema = z.object({
  exports: z.array(klecxDataExportSchema),
  nextAllowedAt: iso.nullable(),
  extraAllowed: z.boolean(),
});
export type KlecxUserExports = z.infer<typeof klecxUserExportsSchema>;

/** `POST /exports/:id/rerun`. */
export const klecxRerunExportSchema = z.object({ export: klecxDataExportSchema });

/** `POST /users/:id/exports/allow-extra`. */
export const klecxAllowExtraExportSchema = z.object({ extraAllowed: z.literal(true) });
