import { clsx } from "clsx";

/** The one container style used for every block of data in the product. */
export function Panel({
  title,
  subtitle,
  aside,
  children,
  className,
  id,
}: {
  title?: string;
  subtitle?: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={clsx("rounded-[var(--radius-card)] border border-border bg-surface-1", className)}>
      {title ? (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-tight text-text-primary">{title}</h2>
            {subtitle ? <p className="mt-1 text-xs leading-relaxed text-text-muted">{subtitle}</p> : null}
          </div>
          {aside ? <div className="flex flex-wrap items-center gap-2">{aside}</div> : null}
        </header>
      ) : null}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Kpi({ label, value, note, chip }: { label: string; value: React.ReactNode; note?: React.ReactNode; chip?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-[var(--radius-card)] border border-border bg-surface-1 p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold tracking-[0.12em] text-text-muted uppercase">{label}</p>
        {chip}
      </div>
      <div className="num text-2xl font-semibold tracking-tight text-text-primary md:text-3xl">{value}</div>
      {note ? <div className="text-xs leading-relaxed text-text-muted">{note}</div> : null}
    </div>
  );
}
