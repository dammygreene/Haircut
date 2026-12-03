import { formatPct, formatUsd, NA } from "@/lib/view-model";

export interface RecoveryBar {
  key: string;
  label: string;
  tag: string;
  /** Recovery as a percentage of market value. Null means not available, drawn as an empty slot. */
  recoveryPct: string | null;
  recoveryUsd: string | null;
  reason?: string | null;
}

/**
 * Horizontal recovery ladder on a fixed 0–100% scale. The reference line is the displayed market value.
 * A missing value is drawn as an empty, labelled slot, never as a zero-length bar.
 */
export function RecoveryChart({ bars, marketValueUsd }: { bars: RecoveryBar[]; marketValueUsd: string | null }) {
  return (
    <div className="space-y-4">
      <div className="relative" role="img" aria-label="Estimated recovery as a share of displayed value">
        <div className="space-y-3">
          {bars.map((b) => {
            const n = b.recoveryPct === null ? null : Math.max(0, Math.min(100, Number(b.recoveryPct)));
            return (
              <div key={b.key} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 sm:grid-cols-[minmax(0,11rem)_1fr_auto]">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-text-primary">{b.label}</p>
                  <p className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">{b.tag}</p>
                </div>
                <div className="relative h-7 rounded-md bg-surface-2">
                  {n === null ? (
                    <div className="absolute inset-0 rounded-md border border-dashed border-border-strong" aria-hidden />
                  ) : (
                    <div className="absolute inset-y-0 left-0 rounded-md bg-accent/70" style={{ width: `${n}%` }} aria-hidden />
                  )}
                  <div className="absolute inset-y-0 right-0 w-px bg-border-strong" aria-hidden />
                </div>
                <div className="num w-24 text-right">
                  {n === null ? (
                    <span className="text-xs text-text-muted">{b.reason ?? NA}</span>
                  ) : (
                    <>
                      <p className="text-sm font-semibold text-text-primary">{formatPct(b.recoveryPct)}</p>
                      <p className="text-[11px] text-text-muted">{formatUsd(b.recoveryUsd)}</p>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex justify-between pl-[calc(9rem+0.75rem)] text-[10px] text-text-muted sm:pl-[calc(11rem+0.75rem)]">
          <span>0%</span>
          <span>50%</span>
          <span>100% = displayed value {formatUsd(marketValueUsd)}</span>
        </div>
      </div>
    </div>
  );
}

/** Mini bar for tables: a haircut from 0 to 100%. Missing values render as text, not as a bar. */
export function HaircutBar({ pct }: { pct: number | null }) {
  if (pct === null || !Number.isFinite(pct)) return <span className="text-xs text-text-muted">{NA}</span>;
  const w = Math.max(0, Math.min(100, pct));
  return (
    <div className="flex items-center gap-2">
      <span className="num w-14 text-right text-sm font-semibold text-text-primary">{pct.toFixed(1)}%</span>
      <span className="relative hidden h-1.5 w-20 rounded-full bg-surface-3 sm:block" aria-hidden>
        <span className="absolute inset-y-0 left-0 rounded-full bg-warning/80" style={{ width: `${w}%` }} />
      </span>
    </div>
  );
}
