import "server-only";
import { notFound } from "next/navigation";
import { KlecxError, type KlecxErrorView } from "@/server/klecx/client";
import { Refused } from "@/server/authz/permissions";

/**
 * For pages that read from Klecx: the data, or Klecx's error to show with
 * `ErrorState` (its request ids make it traceable). "Not found" (Klecx's 404
 * or an id that can't exist) becomes the page's 404.
 */
export async function klecxResult<T>(
  fn: () => Promise<T>
): Promise<
  { data: T; error?: never } | { data?: never; error: KlecxErrorView }
> {
  try {
    return { data: await fn() };
  } catch (err) {
    if (err instanceof KlecxError) {
      if (err.status === 404) notFound();
      return { error: err.toView() };
    }
    if (err instanceof Refused && err.code === "not_found") notFound();
    throw err;
  }
}
