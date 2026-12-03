export function PageHeader({ eyebrow, title, description }: { eyebrow?: string; title: string; description?: string }) {
  return (
    <header className="mb-8 space-y-2">
      {eyebrow ? <p className="text-xs font-semibold tracking-[0.14em] text-accent uppercase">{eyebrow}</p> : null}
      <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">{title}</h1>
      {description ? <p className="max-w-3xl text-text-secondary">{description}</p> : null}
    </header>
  );
}
