import type { ReactNode } from 'react';

/** The bordered card every Табло block sits in (dashboard-soon's Block, kept for the real figures). */
export function ReportBlock({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-lg border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={id} className="text-section text-ink">{title}</h3>
        {note && <p className="text-small text-muted-foreground tabular-nums">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/** One horizontal bar row: label, bar, figure (+ trailing text). `ratio` is 0..1 of the bar's track. */
export function BarRow({ label, ratio, display, trailing, extra }: { label: string; ratio: number; display: string; trailing?: string; extra?: string }) {
  const width = ratio > 0 ? `${Math.max(2, ratio * 100)}%` : '0%';
  return (
    <li className="text-small tabular-nums">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
        <span className="truncate text-ink">{label}</span>
        <span className="text-right text-ink">
          {display}
          {trailing && <span className="ml-1.5 text-muted-foreground">{trailing}</span>}
        </span>
      </div>
      <span aria-hidden className="mt-1 block h-2 overflow-hidden rounded-full bg-muted">
        <span className="block h-full rounded-full bg-primary" style={{ width }} />
      </span>
      {extra && <span className="mt-0.5 block text-muted-foreground">{extra}</span>}
    </li>
  );
}
