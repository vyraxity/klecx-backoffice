import Link from "next/link";
import { DateTime, StatusBadge } from "@/components/shared";
import { personPath } from "@/lib/routes/people";
import {
  isWaiting,
  ticketAge,
  ticketPath,
  ticketStatusLabel,
  ticketTopicLabel,
  TICKET_STATUS_TONES,
} from "@/lib/support/tickets";
import type { KlecxSupportTicketListItem } from "@/lib/schemas/klecx/support";

/**
 * Step 4.5: a list of support tickets (the inbox and the person's Support
 * tab). No message text: the ticket page shows it.
 */
export function TicketTable({
  items,
  caption,
  showPerson = true,
  now = new Date(),
}: {
  items: KlecxSupportTicketListItem[];
  caption: string;
  showPerson?: boolean;
  now?: Date;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted/50 text-left">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              Ticket
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Status
            </th>
            {showPerson ? (
              <th scope="col" className="px-3 py-2 font-medium">
                From
              </th>
            ) : null}
            <th scope="col" className="px-3 py-2 font-medium">
              Sent
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Age
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((t) => (
            <tr key={t.id} className="border-t" data-testid="ticket-row">
              <td className="px-3 py-2">
                <Link
                  href={ticketPath(t.id)}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {ticketTopicLabel(t.topic)}
                </Link>
                <div className="text-muted-foreground font-mono text-xs">
                  {t.id}
                  {t.screenshotCount > 0
                    ? ` · ${t.screenshotCount} screenshot${t.screenshotCount === 1 ? "" : "s"}`
                    : ""}
                </div>
              </td>
              <td className="px-3 py-2">
                <StatusBadge tone={TICKET_STATUS_TONES[t.status]} dot>
                  {ticketStatusLabel(t.status)}
                </StatusBadge>
              </td>
              {showPerson ? (
                <td className="px-3 py-2">
                  {t.userId ? (
                    <Link
                      href={personPath(t.userId)}
                      className="underline-offset-4 hover:underline"
                    >
                      {t.email}
                    </Link>
                  ) : (
                    <span>
                      {t.email}{" "}
                      <span className="text-muted-foreground text-xs">
                        (signed out)
                      </span>
                    </span>
                  )}
                </td>
              ) : null}
              <td className="px-3 py-2">
                <DateTime value={t.createdAt} />
              </td>
              <td className="px-3 py-2 text-right tabular-nums">
                {isWaiting(t.status) ? ticketAge(t.createdAt, now) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
