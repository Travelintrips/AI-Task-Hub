/** A receipt can advance delivery, but never undo confirmed delivery/read. */
export function canAdvanceJobWaDeliveryStatus(current: string, incoming: string): boolean {
  switch (current) {
    case "queued":
      return incoming === "sent" || incoming === "delivered" || incoming === "read" || incoming === "failed";
    case "sent":
      return incoming === "delivered" || incoming === "read" || incoming === "failed";
    case "delivered":
      return incoming === "read";
    default:
      return false;
  }
}
