import { Badge } from "@/components/badge";
import { LABEL_MEANING, labelTone, type ProvenanceLabel } from "@/lib/view-model";

/** Every provenance label goes through here, so wording and meaning stay identical everywhere. */
export function ProvenanceChip({ label }: { label: ProvenanceLabel }) {
  return (
    <span title={LABEL_MEANING[label]} className="inline-flex">
      <Badge tone={labelTone(label)}>{label}</Badge>
    </span>
  );
}
