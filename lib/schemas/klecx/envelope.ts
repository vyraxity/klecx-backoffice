import { z } from "zod";

/**
 * What every Klecx admin route answers (Klecx `server/http/route.ts`):
 * `{ data }` on success, `{ error: { code, message, details?, requestId } }`
 * otherwise. Unknown keys are stripped (zod's default for objects).
 */
export function klecxDataEnvelope<T extends z.ZodType>(data: T) {
  return z.object({ data });
}

export const klecxErrorEnvelope = z.object({
  error: z.object({
    code: z.string().max(100),
    message: z.string().max(1000),
    details: z.unknown().optional(),
    requestId: z.string().max(200).optional(),
  }),
});
