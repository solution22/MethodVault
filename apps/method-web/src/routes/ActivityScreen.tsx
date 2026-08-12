/**
 * /activity — read-only audit list. Slice 1 (plan §14 lists "activity" among the seven screens).
 *
 * READ-ONLY IS STRUCTURAL, NOT A SETTING. There is no filter that mutates, no acknowledge, no
 * dismiss, no bulk action. Plan §7: the audit chain is written by a SECURITY DEFINER function
 * and `mv_app` holds no INSERT/UPDATE/DELETE on `audit_events` at all. The UI having no write
 * affordance is the visible half of that.
 *
 * REDACTION vs OMISSION, both rendered, deliberately different (plan §9):
 *   - REDACTED rows are PRESENT with the identity withheld, "because omission makes an audit tool
 *     silently wrong".
 *   - OMITTED rows are absent, replaced by a COUNT, because a redacted row still discloses
 *     activity volume for a resource the viewer is denied.
 * Getting these the same way round is the difference between an audit tool and a misleading one.
 */
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { AuditTimeline } from '@/components/AuditTimeline';
import { PageHeader } from '@/shell/AppShell';
import { mockAuditEvents, mockOmittedAuditCount } from '@/data/fixtures';

export function ActivityScreen(): ReactNode {
  const search = useSearch({ from: '/_app/activity' });
  const navigate = useNavigate();

  const events = useMemo(
    () =>
      search.outcome === 'all'
        ? mockAuditEvents
        : mockAuditEvents.filter((event) => event.outcome === search.outcome),
    [search.outcome],
  );

  return (
    <div className="h-full overflow-y-auto">
      <PageHeader
        title="Activity"
        description="Every action against your vaults, in the order it happened. This log cannot be edited or deleted, including by us."
      />

      <div className="px-6 pb-8">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <label htmlFor="mv-activity-outcome" className="text-label text-fg-muted">
            Outcome
          </label>
          <select
            id="mv-activity-outcome"
            value={search.outcome}
            onChange={(event) => {
              void navigate({
                to: '/activity',
                search: (previous) => ({
                  ...previous,
                  outcome: event.target.value as typeof search.outcome,
                }),
              });
            }}
            className="h-8 rounded-[var(--radius-control)] border border-border-strong bg-surface px-2 text-compact text-fg"
          >
            <option value="all">All outcomes</option>
            <option value="success">Succeeded</option>
            <option value="denied">Denied</option>
            <option value="failed">Failed</option>
          </select>
        </div>

        <Card className="overflow-hidden">
          <AuditTimeline events={events} omittedCount={mockOmittedAuditCount} />
        </Card>

        <div className="mt-4 flex flex-col gap-2">
          <p className="flex gap-2 text-label text-fg-muted">
            <Icon name="shield-check" size={13} className="mt-0.5 shrink-0 text-success-fg" />
            <span>
              Credential names appear here because your device holds the keys to decrypt them.
              Notification emails never contain a vault or credential name.
            </span>
          </p>
          <p className="flex gap-2 text-label text-fg-muted">
            <Icon name="info" size={13} className="mt-0.5 shrink-0" />
            <span>
              Chain verification, signed checkpoints and export are not in this slice. When they
              arrive, this screen will show whether the chain verified — and say so loudly if it
              did not.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
