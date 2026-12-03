/** Renders an unavailable value. Never shows 0 in place of a missing number. */
export function NotAvailable({ reason }: { reason: string }) {
  return (
    <span className="text-text-muted">
      <span className="font-medium text-text-secondary">Not available</span>
      <span className="block text-xs text-text-muted">{reason}</span>
    </span>
  );
}
