/**
 * The auto-lock warning.
 *
 * ============================================================================================
 * WCAG 2.2 SC 2.4.11 — FOCUS NOT OBSCURED (MINIMUM)
 * ============================================================================================
 * Plan §8 names 2.4.11 as one of the criteria that "actually bite": "the auto-lock warning must
 * not obscure the focused control".
 *
 * The obvious implementation — a fixed-position toast, or a modal "are you still there?" dialog —
 * fails it. A toast in the bottom-right covers whatever is focused there; a modal steals focus
 * from a half-completed form and, worse, a user who dismisses it by pressing Escape has now
 * pressed a key, which counts as activity, so the modal teaches people to dismiss security
 * prompts reflexively.
 *
 * This is instead an IN-FLOW banner at the top of the main region. It pushes content down rather
 * than covering it, so nothing focused can be obscured at any scroll position or zoom level. It
 * takes no focus. The announcement is assertive because a 60-second warning is time-critical
 * (SC 2.2.1), and the "Stay unlocked" button is a real, reachable control for anyone who wants to
 * act on it deliberately.
 */
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { formatCountdown } from '@/lib/clock';

export function IdleWarningBanner({
  msRemaining,
  onStayUnlocked,
  onLockNow,
}: {
  msRemaining: number;
  onStayUnlocked: () => void;
  onLockNow: () => void;
}): ReactNode {
  return (
    <div
      // role="status" rather than role="alert": the live region in <LiveRegionProvider> already
      // announces this assertively once. A second assertive region that updates every second
      // would interrupt the screen reader on every tick and make the warning unusable.
      role="status"
      className="flex flex-wrap items-center gap-3 border-b border-warning-border bg-warning-bg px-4 py-2.5"
    >
      <Icon name="clock" size={17} className="shrink-0 text-warning-fg" />
      <p className="min-w-0 flex-1 text-compact text-warning-fg">
        <span className="font-medium">{`Your vault locks in ${formatCountdown(msRemaining)}.`}</span>{' '}
        <span className="text-fg-secondary">
          Anything you have revealed will be hidden and you will need your master password again.
        </span>
      </p>
      <div className="flex shrink-0 gap-2">
        <Button size="sm" variant="ghost" onClick={onLockNow}>
          Lock now
        </Button>
        <Button size="sm" variant="secondary" onClick={onStayUnlocked}>
          Stay unlocked
        </Button>
      </div>
    </div>
  );
}
