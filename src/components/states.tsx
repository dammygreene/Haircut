import Link from "next/link";
import { AlertTriangle, Inbox, Clock } from "lucide-react";

/** Empty: the store is reachable and holds no matching data. Says what to do next. */
export function EmptyState({ title, body, action }: { title: string; body: string; action?: { href: string; label: string } }) {
  return (
    <div className="flex flex-col items-start gap-3 py-8">
      <span className="grid size-10 place-items-center rounded-lg border border-border bg-surface-2 text-text-muted">
        <Inbox className="size-5" aria-hidden />
      </span>
      <h3 className="text-base font-semibold text-text-primary">{title}</h3>
      <p className="max-w-xl text-sm leading-relaxed text-text-secondary">{body}</p>
      {action ? (
        <Link href={action.href} className="text-sm font-medium text-accent-strong underline-offset-4 hover:underline">
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}

/** Error: the store could not be read. No values are shown, and nothing is substituted. */
export function ErrorState({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-lg border border-danger/40 bg-danger/10 p-4">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
      <div className="text-sm">
        <p className="font-semibold text-danger">Data unavailable</p>
        <p className="mt-1 text-text-secondary">{message} No values are shown in place of the missing data.</p>
      </div>
    </div>
  );
}

/** Stale: the assessment is older than the freshness window. Still shown, clearly marked. */
export function StaleBanner({ ageText, minutes }: { ageText: string; minutes: number }) {
  return (
    <div role="status" className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4">
      <Clock className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <p className="text-sm text-text-secondary">
        <span className="font-semibold text-warning">STALE snapshot.</span> Assessed {ageText}, beyond the {minutes}-minute freshness window. Values
        are shown as stored and are not a current position.
      </p>
    </div>
  );
}

/** Recorded-data notice. Shown on every page that displays a RECORDED assessment. */
export function RecordedNotice() {
  return (
    <div role="note" className="flex items-start gap-3 rounded-lg border border-border-strong bg-surface-2 p-4">
      <p className="text-sm text-text-secondary">
        <span className="font-semibold text-text-primary">RECORDED development data.</span> These figures come from stored offline fixtures, not from
        live market feeds. They must not be read as current market information.
      </p>
    </div>
  );
}
