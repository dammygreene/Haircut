import { PageHeader } from "@/components/page-header";

/** Standard page frame: eyebrow, title, one-sentence purpose, then content. */
export function PageShell({ eyebrow, title, description, actions, children }: { eyebrow: string; title: string; description: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeader eyebrow={eyebrow} title={title} description={description} />
        {actions ? <div className="mb-8">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}
