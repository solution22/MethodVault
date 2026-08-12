/**
 * The right-hand detail drawer — the dominant pattern on mockups 2, 3, 4, 5 and 6.
 *
 * NON-MODAL by default, which is a deliberate departure from how these are usually built.
 *
 * The mockups show the drawer open ALONGSIDE a live, scrollable, still-interactive list; on
 * mockup 6 the selected row stays highlighted and the user is expected to move between rows with
 * the drawer open. A modal dialog would trap focus, mark the list `aria-hidden`, and make that
 * flow impossible for keyboard and screen-reader users while leaving it available to everyone
 * else — which is the failure mode where an app passes axe and is unusable.
 *
 * So: a `complementary` landmark with an explicit label, focus MOVED to it on open (not trapped),
 * Escape to close, and focus returned to the row that opened it. Radix Dialog is deliberately not
 * used here; it is used for the step-up prompt, which genuinely is modal.
 *
 * On narrow viewports the drawer covers the list, and there it DOES become modal — a covered
 * background that is still tabbable is worse than a trap.
 */
import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { IconButton } from './Button';

export interface DrawerProps {
  readonly open: boolean;
  readonly title: string;
  readonly subtitle?: ReactNode;
  readonly onClose: () => void;
  readonly children: ReactNode;
  /** Element to restore focus to on close. Usually the row or card that opened the drawer. */
  readonly returnFocusTo?: React.RefObject<HTMLElement | null>;
}

export function Drawer({ open, title, subtitle, onClose, children, returnFocusTo }: DrawerProps): ReactNode {
  const panelRef = useRef<HTMLDivElement>(null);
  const headingId = useId();

  useEffect(() => {
    if (!open) return;
    // Move focus to the panel so the next Tab lands inside it and a screen reader announces the
    // heading. tabIndex={-1} on the panel makes it programmatically focusable without adding it
    // to the tab order.
    panelRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
      returnFocusTo?.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose, returnFocusTo]);

  if (!open) return null;

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      aria-labelledby={headingId}
      className={cn(
        'flex w-full shrink-0 flex-col border-l border-border bg-surface-raised',
        'lg:w-[var(--spacing-drawer)]',
        // Narrow viewports: cover the content. See the modality note above.
        'fixed inset-0 z-40 lg:static lg:z-auto',
      )}
    >
      <div className="flex items-start justify-between gap-3 border-b border-hairline px-4 py-4">
        <div className="min-w-0">
          <h2 id={headingId} className="text-lg font-semibold leading-6 text-fg">
            {title}
          </h2>
          {subtitle !== undefined ? <div className="mt-1 text-compact text-fg-muted">{subtitle}</div> : null}
        </div>
        <IconButton
          icon="x"
          label={`Close ${title} details`}
          variant="ghost"
          onClick={() => {
            onClose();
            returnFocusTo?.current?.focus();
          }}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
    </aside>
  );
}

/** Label/value row used throughout the drawer bodies. */
export function DrawerField({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <div className="grid grid-cols-[110px_1fr] items-start gap-3 py-2">
      <dt className="text-compact text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-compact text-fg">{children}</dd>
    </div>
  );
}

export function DrawerSection({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <section className="border-t border-hairline py-3 first:border-t-0 first:pt-0">
      <h3 className="mb-2 text-label font-semibold uppercase tracking-wide text-fg-muted">{title}</h3>
      {children}
    </section>
  );
}
