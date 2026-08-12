/**
 * The audit / activity timeline. Mockup 1's "Live activity" card and the `/activity` screen.
 *
 * Two things here come straight from the plan and are easy to get wrong:
 *
 * 1. REDACTION IS NOT OMISSION (plan §9). A viewer with org-scope `view_history` sees the row —
 *    action, outcome, timestamp, target KIND — with only the identity withheld, "because omission
 *    makes an audit tool silently wrong". The UI must therefore render a visible, labelled
 *    redacted row. A viewer WITHOUT that capability gets omission plus a count, because a
 *    redacted row still discloses activity volume for a resource they are denied — so the two
 *    cases look different on screen and the component takes `omittedCount` separately.
 *
 * 2. ITEM NAMES ARE FINE HERE (docs/12 §4): "The Live activity feed shows item names — fine
 *    in-app, because the client holds the keys." What must never carry a name is a NOTIFICATION
 *    EMAIL (decision D8). Nothing in this component may be reused to compose one.
 */
import type { ReactNode } from 'react';
import { formatTimestamp, formatRelative } from '@/lib/clock';
import type { AuditEventView, AuditOutcome } from '@/types/pending';
import { Icon } from './ui/Icon';
import type { IconName } from './ui/Icon';
import { StatusBadge } from './StatusBadge';

const OUTCOME_ICON: Readonly<Record<AuditOutcome, { icon: IconName; className: string; label: string }>> = {
  success: { icon: 'check-circle', className: 'bg-success-bg text-success-fg', label: 'Succeeded' },
  denied: { icon: 'minus-circle', className: 'bg-danger-bg text-danger-fg', label: 'Denied' },
  failed: { icon: 'alert-triangle', className: 'bg-warning-bg text-warning-fg', label: 'Failed' },
};

/**
 * Action labels. A closed map, not `action.replace('_', ' ')` — the server sends machine codes
 * and the client owns the wording (plan §8). An unmapped code renders verbatim in a monospace
 * face so a missing translation is visibly a missing translation rather than plausible prose.
 */
const ACTION_LABEL: Readonly<Record<string, string>> = {
  'item.created': 'Credential created',
  'item.updated': 'Credential updated',
  'item.revealed': 'Password revealed',
  'item.copied': 'Password copied',
  'item.launched': 'Site launched and password copied',
  'item.read_aloud': 'Password read aloud',
  'item.rotated': 'Credential rotated',
  'vault.created': 'Vault created',
  'vault.unlocked': 'Vault unlocked',
  'vault.locked': 'Vault locked',
  'device.enrolled': 'Device enrolled',
  'device.verified': 'New device verified',
  'session.started': 'Signed in',
  'session.revoked': 'Session revoked',
  'grant.changed': 'Access changed',
};

export function AuditTimeline({
  events,
  omittedCount = 0,
  dense = false,
}: {
  readonly events: readonly AuditEventView[];
  /**
   * Rows the viewer is not permitted to see AT ALL. Rendered as a count, never as placeholder
   * rows — see the redaction-vs-omission note above.
   */
  readonly omittedCount?: number;
  readonly dense?: boolean;
}): ReactNode {
  if (events.length === 0 && omittedCount === 0) {
    return <p className="px-4 py-8 text-center text-compact text-fg-muted">No activity recorded yet.</p>;
  }

  return (
    <>
      <ol className="flex flex-col">
        {events.map((event) => (
          <AuditRow key={event.id} event={event} dense={dense} />
        ))}
      </ol>
      {omittedCount > 0 ? (
        <p className="border-t border-hairline px-4 py-3 text-compact text-fg-muted">
          <Icon name="info" size={14} className="mr-1.5 inline align-[-2px]" />
          {`${String(omittedCount)} further ${omittedCount === 1 ? 'event is' : 'events are'} not shown because you do not have permission to view them. The count is shown so this list is not silently incomplete.`}
        </p>
      ) : null}
    </>
  );
}

function AuditRow({ event, dense }: { event: AuditEventView; dense: boolean }): ReactNode {
  const outcome = OUTCOME_ICON[event.outcome];
  const label = ACTION_LABEL[event.action];

  return (
    <li className="flex items-start gap-3 border-b border-hairline px-4 py-3 last:border-b-0">
      <span
        className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full ${outcome.className}`}
      >
        <Icon name={outcome.icon} size={15} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-compact font-medium text-fg">
            {label ?? <code className="font-mono text-fg-muted">{event.action}</code>}
          </span>
          {event.outcome !== 'success' ? (
            <StatusBadge tone={event.outcome === 'denied' ? 'danger' : 'warning'}>
              {outcome.label}
            </StatusBadge>
          ) : null}
        </div>

        <p className="mt-0.5 truncate text-compact text-fg-muted">
          {event.redacted ? (
            /*
             * The redacted row. Plan §8's wording for a trace node the viewer cannot decrypt is
             * "a collection you cannot view"; the same phrasing is used here so a user meets one
             * consistent idea of redaction across the audit list and the access explainer.
             */
            <span className="italic">
              {`A ${event.targetKind} you cannot view — actor withheld`}
            </span>
          ) : (
            <>
              {event.targetName ?? `A ${event.targetKind}`}
              {event.actorDisplayName !== null ? ` · ${event.actorDisplayName}` : ''}
            </>
          )}
        </p>
      </div>

      {/*
        A visible relative time with the exact timestamp available on hover and to assistive tech.
        "12m ago" alone is unusable for an audit trail; the absolute value alone is unreadable in
        a feed. <time> gives both without a tooltip that keyboard users cannot reach.
      */}
      <time
        dateTime={new Date(event.atMs).toISOString()}
        className="shrink-0 text-label text-fg-muted"
        title={formatTimestamp(event.atMs)}
      >
        {dense ? formatRelative(event.atMs) : formatTimestamp(event.atMs)}
        <span className="mv-sr-only">{`, ${formatTimestamp(event.atMs)}`}</span>
      </time>
    </li>
  );
}
