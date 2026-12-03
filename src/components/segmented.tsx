import Link from "next/link";
import { clsx } from "clsx";

export function Segmented({ options, active, label }: { options: { href: string; label: string; key: string }[]; active: string; label: string }) {
  return (
    <nav aria-label={label} className="inline-flex rounded-lg border border-border bg-surface-1 p-1">
      {options.map((o) => (
        <Link
          key={o.key}
          href={o.href}
          aria-current={o.key === active ? "page" : undefined}
          className={clsx(
            "rounded-md px-3 py-1.5 text-xs font-semibold tracking-wide transition-colors",
            o.key === active ? "bg-surface-3 text-text-primary" : "text-text-muted hover:text-text-primary",
          )}
        >
          {o.label}
        </Link>
      ))}
    </nav>
  );
}
