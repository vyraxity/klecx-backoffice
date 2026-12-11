import { ErrorState } from "@/components/shared";
import type { KlecxErrorView } from "@/server/klecx/client";

/** A Klecx call that failed, with both request ids for tracing. */
export function KlecxErrorBox({
  error,
  title = "Klecx couldn't answer",
}: {
  error: KlecxErrorView;
  title?: string;
}) {
  return (
    <ErrorState
      title={title}
      message={`${error.message} (${error.code}${error.klecxRequestId ? `, Klecx request ${error.klecxRequestId}` : ""})`}
      requestId={error.requestId}
    />
  );
}
