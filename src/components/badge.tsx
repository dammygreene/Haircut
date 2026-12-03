import { clsx } from "clsx";

/** Every provenance or status label in the UI goes through this component so the wording is uniform. */
export type BadgeTone = "live" | "quote" | "simulated" | "verified" | "stale" | "warning" | "neutral" | "danger";

const TONES: Record<BadgeTone, string> = {
  live: "border-info/40 bg-info/10 text-info",
  quote: "border-accent/40 bg-accent/10 text-accent-strong",
  simulated: "border-warning/40 bg-warning/10 text-warning",
  verified: "border-accent/50 bg-accent/15 text-accent-strong",
  stale: "border-warning/50 bg-warning/10 text-warning",
  warning: "border-warning/40 bg-warning/10 text-warning",
  neutral: "border-border-strong bg-surface-2 text-text-secondary",
  danger: "border-danger/40 bg-danger/10 text-danger",
};

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: React.ReactNode }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-wide uppercase",
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}
