import { Badge } from "@/components/badge";
import { COLLATERAL_COPY, type CollateralStatus } from "@/lib/view-model";

export function CollateralChip({ status }: { status: CollateralStatus }) {
  const c = COLLATERAL_COPY[status];
  return (
    <span title={c.meaning} className="inline-flex">
      <Badge tone={c.tone}>{c.title}</Badge>
    </span>
  );
}
