/**
 * The honest placeholder.
 *
 * Every route in plan §8's route tree that is not in the Slice 1 scope renders this instead of a
 * screen. It states what the route will become, which stage it lands in, and that nothing here is
 * implemented.
 *
 * Why this rather than a plausible-looking empty state: a screen that looks finished and returns
 * no data is indistinguishable from a screen that is finished and genuinely has no data. During
 * a security review, during QA, and during a demo, that ambiguity costs more than an ugly page.
 * CLAUDE.md: "Never claim completion when required tests have not run."
 */
import type { ReactNode } from 'react';
import { Icon } from './ui/Icon';

export interface NotInThisSliceProps {
  readonly title: string;
  /** The route path, verbatim, so it can be matched against plan §8. */
  readonly route: string;
  /** Which stage this screen belongs to (docs/12 §1, plan §14). */
  readonly stage: string;
  /** One sentence on what it will do. Optional; omit rather than invent. */
  readonly summary?: string;
}

export function NotInThisSlice({ title, route, stage, summary }: NotInThisSliceProps): ReactNode {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-start gap-4 px-6 py-16">
      <span className="grid size-11 place-items-center rounded-[var(--radius-control)] border border-border bg-surface text-fg-muted">
        <Icon name="info" size={20} />
      </span>

      <div>
        <h1 className="text-page-title font-semibold text-fg">{title}</h1>
        <p className="mt-1 text-body text-fg-secondary">Not in this slice.</p>
      </div>

      <p className="text-body text-fg-secondary">
        This route exists so the navigation and the guard chain are real, but the screen has not
        been built. Nothing on this page is wired to data, and nothing you do here is saved.
      </p>

      {summary !== undefined ? <p className="text-body text-fg-secondary">{summary}</p> : null}

      <dl className="mv-card w-full divide-y divide-hairline text-compact">
        <div className="flex justify-between gap-4 px-4 py-2.5">
          <dt className="text-fg-muted">Route</dt>
          <dd className="font-mono text-fg">{route}</dd>
        </div>
        <div className="flex justify-between gap-4 px-4 py-2.5">
          <dt className="text-fg-muted">Planned for</dt>
          <dd className="text-fg">{stage}</dd>
        </div>
        <div className="flex justify-between gap-4 px-4 py-2.5">
          <dt className="text-fg-muted">Status</dt>
          <dd className="text-fg">Frame only — no API, no crypto, no data</dd>
        </div>
      </dl>
    </div>
  );
}
