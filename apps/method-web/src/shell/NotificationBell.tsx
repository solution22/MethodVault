import type { ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Icon } from '@/components/ui/Icon';

/**
 * The bell from mockup 1, with its unread badge.
 *
 * TWO CONSTRAINTS ON WHAT MAY EVER APPEAR IN HERE:
 *
 * 1. Threat 6 in plan §4 — "Notification/email side channel: an alert naming an item or vault
 *    leaks the metadata we paid to encrypt." In-app notifications are safer than email because
 *    the client holds the keys and can decrypt a name locally (docs/12 §4 says the same about the
 *    live activity feed), BUT the notification RECORD on the server must carry ids and a message
 *    id, never a name. If a name ever reaches this component it must have been decrypted here.
 *
 * 2. Decision D8 — no notification EMAIL may ever name a vault or item. Nothing in this component
 *    may be reused to compose one.
 *
 * The count is zero in Slice 1: there is no notification table (plan R7 defers `notifications`
 * past MVP) and no event stream yet.
 */
export function NotificationBell({ count }: { count: number }): ReactNode {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          // The count is IN the accessible name. A visual badge alone is invisible to a screen
          // reader, and "Notifications" with no count is a worse experience than the visual one.
          aria-label={
            count === 0
              ? 'Notifications, none unread'
              : `Notifications, ${String(count)} unread`
          }
          className="relative grid size-9 shrink-0 place-items-center rounded-[var(--radius-control)] text-fg-secondary hover:bg-surface-hover hover:text-fg"
        >
          <Icon name="bell" size={19} />
          {count > 0 ? (
            <span
              aria-hidden="true"
              className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-accent-strong px-1 text-[10px] font-semibold text-white"
            >
              {count > 9 ? '9+' : count}
            </span>
          ) : null}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={8}
          align="end"
          className="z-50 w-80 rounded-[var(--radius-card)] border border-border bg-surface-raised p-4 shadow-2xl"
        >
          <h2 className="text-section font-semibold text-fg">Notifications</h2>
          <p className="mt-2 text-compact text-fg-muted">
            Not in this slice. Notifications and the event stream arrive with the rest of Slice 1;
            notification bodies will never contain a vault or credential name.
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
