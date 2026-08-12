/**
 * Status badge — ALWAYS icon AND text. Never colour alone.
 *
 * docs/07 "No colour-only security status"; docs/12 §2 "Every status is icon plus text, never
 * colour alone"; plan §8 repeats it for the capability list. This is SC 1.4.1 Use of Colour, and
 * in this product it is not a formality: the difference between "Strong" and "Restricted" on a
 * credential row is the difference between two security postures, and roughly 1 in 12 men cannot
 * reliably separate the mockup's green from its amber.
 *
 * The component makes the rule structural — `children` is required and the icon is chosen from
 * the tone, so there is no prop combination that produces a coloured dot with no text.
 *
 * Foreground colours are the CORRECTED tokens from tokens.css, not the mockup values. The
 * mockup's #EF4444 on a red-tinted pill measures 3.96:1 and fails; --color-danger-fg measures
 * 5.37:1. Same for the accent. See the contrast table at the top of tokens.css.
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Icon } from './ui/Icon';
import type { IconName } from './ui/Icon';

export type StatusTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

const TONES: Readonly<Record<StatusTone, { className: string; icon: IconName }>> = {
  success: {
    className: 'bg-success-bg text-success-fg border-success-border',
    icon: 'check-circle',
  },
  warning: {
    className: 'bg-warning-bg text-warning-fg border-warning-border',
    icon: 'alert-triangle',
  },
  danger: {
    className: 'bg-danger-bg text-danger-fg border-danger-border',
    icon: 'alert-octagon',
  },
  neutral: {
    className: 'bg-neutral-bg text-neutral-fg border-neutral-border',
    icon: 'minus-circle',
  },
  info: { className: 'bg-info-bg text-info-fg border-info-border', icon: 'info' },
};

export interface StatusBadgeProps {
  readonly tone: StatusTone;
  /** Required — this is the "text" half of "icon and text". */
  readonly children: string;
  /** Override the tone's default glyph when a more specific one exists (e.g. 'rotate'). */
  readonly icon?: IconName;
  /**
   * Extra context for screen readers where the visible label is necessarily terse.
   * "Rotation due" becomes "Rotation due, 4 days overdue".
   */
  readonly description?: string;
  readonly className?: string;
}

export function StatusBadge({
  tone,
  children,
  icon,
  description,
  className,
}: StatusBadgeProps): ReactNode {
  const spec = TONES[tone];
  if (__MV_DEV__ && children.trim().length === 0) {
    throw new Error(
      '[mv/StatusBadge] A status badge with no text is a colour-only status indicator ' +
        '(WCAG 1.4.1 failure). Provide a label.',
    );
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] border',
        'px-2 py-0.5 text-label font-medium',
        spec.className,
        className,
      )}
    >
      <Icon name={icon ?? spec.icon} size={13} />
      <span>{children}</span>
      {description !== undefined ? <span className="mv-sr-only">{`, ${description}`}</span> : null}
    </span>
  );
}

/* ---------------------------------------------------------------------------------------------
 * The product's fixed status vocabulary, so a tone is chosen once rather than per screen.
 *
 * NOTE ON SLICE 1: "Strong" / "Weak" are computed CLIENT-SIDE from decrypted material and are
 * never persisted (docs/12 §4). They are OUT of Slice 1 (docs/12 §6: "no health scoring"), so the
 * strength variants below are declared for later use and are not rendered anywhere yet.
 * ------------------------------------------------------------------------------------------ */

export type ItemStatus =
  | 'strong'
  | 'weak'
  | 'protected'
  | 'rotation_due'
  | 'restricted'
  | 'high_sensitivity'
  | 'not_shared';

const ITEM_STATUS: Readonly<Record<ItemStatus, { tone: StatusTone; label: string; icon?: IconName }>> = {
  strong: { tone: 'success', label: 'Strong', icon: 'shield-check' },
  weak: { tone: 'danger', label: 'Weak' },
  protected: { tone: 'success', label: 'Protected', icon: 'lock' },
  rotation_due: { tone: 'warning', label: 'Rotation due', icon: 'rotate' },
  restricted: { tone: 'danger', label: 'Restricted', icon: 'minus-circle' },
  high_sensitivity: { tone: 'danger', label: 'High sensitivity' },
  not_shared: { tone: 'neutral', label: 'Not shared' },
};

export function ItemStatusBadge({ status }: { status: ItemStatus }): ReactNode {
  const spec = ITEM_STATUS[status];
  return (
    <StatusBadge tone={spec.tone} {...(spec.icon !== undefined ? { icon: spec.icon } : {})}>
      {spec.label}
    </StatusBadge>
  );
}
