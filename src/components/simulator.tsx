"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/badge";
import { ProvenanceChip } from "@/components/provenance-chip";
import { formatPct, formatUsd, NA, type AssessmentSummary } from "@/lib/view-model";

/**
 * Interactive stress. The browser only sends two numbers. The server reruns the risk engine on the
 * stored inputs and returns the result. No maths runs here. Values come back as strings and are shown
 * as given.
 */

interface SimResponse {
  label: "SIMULATED";
  marketValueUsd: string | null;
  scenario: { recoveryUsd: string | null; recoveryPct: string | null; haircutPct: string | null; status: string; reason: string | null; assumptions: string[]; baseSource: string | null };
  storedSevere: { recoveryUsd: string | null; haircutPct: string | null } | null;
  note: string;
}

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ok"; data: SimResponse }
  | { kind: "error"; message: string; issues: string[] };

const PRESETS = [
  { key: "moderate", label: "Moderate", shock: "10", reduction: "25" },
  { key: "severe", label: "Severe", shock: "25", reduction: "50" },
  { key: "none", label: "Reset", shock: "0", reduction: "0" },
] as const;

export function Simulator({ assessments, initialPublicId }: { assessments: AssessmentSummary[]; initialPublicId: string | null }) {
  const first = assessments.find((a) => a.publicId === initialPublicId) ?? assessments[0] ?? null;
  const [publicId, setPublicId] = useState<string | null>(first?.publicId ?? null);
  const [shock, setShock] = useState("10");
  const [reduction, setReduction] = useState("25");
  const [state, setState] = useState<State>({ kind: "idle" });
  const seq = useRef(0);

  const selected = useMemo(() => assessments.find((a) => a.publicId === publicId) ?? null, [assessments, publicId]);

  useEffect(() => {
    if (!publicId) return;
    const mine = ++seq.current;
    const handle = setTimeout(async () => {
      setState({ kind: "loading" });
      try {
        const res = await fetch("/api/simulate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ publicId, priceShockPct: shock, liquidityReductionPct: reduction }),
        });
        const body = (await res.json()) as SimResponse & { error?: { message: string }; issues?: string[] };
        if (mine !== seq.current) return;
        if (!res.ok) {
          setState({ kind: "error", message: body.error?.message ?? "The simulation could not run.", issues: body.issues ?? [] });
          return;
        }
        setState({ kind: "ok", data: body });
      } catch {
        if (mine === seq.current) setState({ kind: "error", message: "Could not reach the simulator. Check the connection and try again.", issues: [] });
      }
    }, 200);
    return () => clearTimeout(handle);
  }, [publicId, shock, reduction]);

  if (assessments.length === 0) return null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section aria-labelledby="sim-controls" className="space-y-6 rounded-[var(--radius-card)] border border-border bg-surface-1 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 id="sim-controls" className="text-sm font-semibold">Stress controls</h2>
          <ProvenanceChip label="SIMULATED" />
        </div>

        <label className="block space-y-2">
          <span className="text-xs font-semibold tracking-wide text-text-muted uppercase">Assessed asset</span>
          <select
            value={publicId ?? ""}
            onChange={(e) => setPublicId(e.target.value)}
            className="w-full rounded-lg border border-border-strong bg-surface-2 px-3 py-2 text-sm text-text-primary focus-visible:outline-2"
          >
            {assessments.map((a) => (
              <option key={a.publicId} value={a.publicId}>
                {a.symbol} · {a.publicId} · {a.dataMode.toUpperCase()}
              </option>
            ))}
          </select>
        </label>

        <Slider id="shock" label="Price shock" value={shock} onChange={setShock} help="Applied to the base recovery." />
        <Slider id="reduction" label="Liquidity reduction" value={reduction} onChange={setReduction} help="Applied to the pool depth proxy." />

        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => {
                setShock(p.shock);
                setReduction(p.reduction);
              }}
              className="rounded-md border border-border-strong px-3 py-1.5 text-xs font-semibold text-text-secondary hover:bg-surface-2 hover:text-text-primary"
            >
              {p.label}
            </button>
          ))}
        </div>

        {selected ? (
          <p className="text-xs leading-relaxed text-text-muted">
            Inputs come from assessment <span className="mono">{selected.publicId}</span>, stored {selected.dataMode === "recorded" ? "as RECORDED data" : "as LIVE data"}.
            Changing the sliders reruns the methodology on those stored inputs. No provider is called.
          </p>
        ) : null}
      </section>

      <section aria-live="polite" aria-labelledby="sim-result" className="space-y-5 rounded-[var(--radius-card)] border border-border bg-surface-1 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 id="sim-result" className="text-sm font-semibold">Result</h2>
          <Badge tone="simulated">Simulated</Badge>
        </div>

        {state.kind === "error" ? (
          <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-4 text-sm">
            <p className="font-semibold text-danger">{state.message}</p>
            {state.issues.length > 0 ? (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-text-secondary">
                {state.issues.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {state.kind === "ok" ? <ResultBody data={state.data} /> : null}
        {state.kind === "loading" ? <p className="text-sm text-text-muted">Recalculating from stored inputs…</p> : null}
        {state.kind === "idle" ? <p className="text-sm text-text-muted">Choose an asset to start.</p> : null}

        <p className="border-t border-border pt-4 text-xs leading-relaxed text-text-muted">
          Simulated outcomes are illustrative. They are not probabilities or forecasts, and they never change the stored assessment.
        </p>
      </section>
    </div>
  );
}

function ResultBody({ data }: { data: SimResponse }) {
  const s = data.scenario;
  if (s.status !== "computed") {
    return <p className="text-sm text-text-secondary">This scenario was {s.status}. {s.reason ?? ""}</p>;
  }
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Metric label="Estimated recovery" value={formatUsd(s.recoveryUsd)} sub={`${formatPct(s.recoveryPct)} of displayed value`} />
        <Metric label="Haircut" value={formatPct(s.haircutPct)} sub={`of ${formatUsd(data.marketValueUsd)} displayed`} />
      </div>
      {data.storedSevere ? (
        <p className="text-xs leading-relaxed text-text-muted">
          For comparison, the stored severe scenario is {formatPct(data.storedSevere.haircutPct)} ({formatUsd(data.storedSevere.recoveryUsd)} recovery).
        </p>
      ) : null}
      <div>
        <p className="mb-2 text-xs font-semibold tracking-wide text-text-muted uppercase">How this was computed</p>
        <ul className="space-y-1.5 text-xs leading-relaxed text-text-secondary">
          {s.assumptions.map((a) => (
            <li key={a} className="flex gap-2">
              <span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-text-muted" />
              <span>{a}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[11px] text-text-muted">Base source: {s.baseSource ?? NA}. {data.note}</p>
      </div>
    </div>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-lg bg-surface-2 p-4">
      <p className="text-[11px] font-semibold tracking-[0.12em] text-text-muted uppercase">{label}</p>
      <p className="num mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-text-muted">{sub}</p>
    </div>
  );
}

function Slider({ id, label, value, onChange, help }: { id: string; label: string; value: string; onChange: (v: string) => void; help: string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-sm font-medium text-text-primary">
          {label}
        </label>
        <output htmlFor={id} className="num text-sm font-semibold text-accent-strong">
          {Number(value).toFixed(1)}%
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={0.5}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full"
      />
      <p className="text-xs text-text-muted">{help}</p>
    </div>
  );
}
