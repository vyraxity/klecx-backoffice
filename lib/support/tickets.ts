import type { StatusTone } from "@/components/shared/status-badge";
import {
  TICKET_STATUS_LABELS,
  TICKET_TOPIC_LABELS,
  type TicketStatus,
} from "@/lib/schemas/klecx/support";

/** Step 4.5: `/support/<ticketId>`, the ticket page. */
export function ticketPath(ticketId: string): string {
  return `/support/${encodeURIComponent(ticketId)}`;
}

export const TICKET_STATUS_TONES: Record<TicketStatus, StatusTone> = {
  OPEN: "warning",
  IN_PROGRESS: "info",
  RESOLVED: "success",
  CLOSED: "neutral",
};

export function ticketStatusLabel(status: TicketStatus): string {
  return TICKET_STATUS_LABELS[status];
}

/** The form's topics get a label; anything else is shown as the person sent it. */
export function ticketTopicLabel(topic: string): string {
  return TICKET_TOPIC_LABELS[topic] ?? topic;
}

/** Open and in-progress tickets are waiting on support; their age matters. */
export function isWaiting(status: TicketStatus): boolean {
  return status === "OPEN" || status === "IN_PROGRESS";
}

/** "3 h", "2 d": how long a ticket has been waiting, from `createdAt` to `now`. */
export function ticketAge(createdAt: string | Date, now: Date = new Date()): string {
  const ms = Math.max(0, now.getTime() - new Date(createdAt).getTime());
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}
