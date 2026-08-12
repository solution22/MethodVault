import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useNavigate } from '@tanstack/react-router';
import { Icon } from '@/components/ui/Icon';
import { Avatar } from '@/components/ui/Avatar';
import { getSession, mockSignOut, subscribeToSession } from '@/auth/mock-auth';
import { clearOwnedPreferences } from '@/platform/persistence-allowlist';
import { useLock } from '@/lock/LockProvider';

/**
 * The user menu from mockup 1's top-right corner.
 *
 * "Lock vault" is a FIRST-CLASS item, not buried. A user who is about to leave their desk needs a
 * one-action lock; if it is hard to find, the 10-minute idle timer becomes the only control and
 * the product is less safe than it looks.
 *
 * "Sign out" locks first, then clears the session. That ordering matters: sign-out must zeroise
 * key material even if the network call to revoke the session fails.
 */
export function UserMenu(): ReactNode {
  const session = useSyncExternalStore(subscribeToSession, getSession, getSession);
  const { lockNow, state } = useLock();
  const navigate = useNavigate();

  if (session === null) return null;

  const unlocked = state.kind === 'unlocked';

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="flex h-9 shrink-0 items-center gap-2 rounded-[var(--radius-control)] px-1.5 text-body text-fg hover:bg-surface-hover"
        >
          <Avatar name={session.displayName} size={26} />
          <span className="hidden sm:block">{session.displayName}</span>
          <Icon name="chevron-down" size={15} className="text-fg-muted" />
          <span className="mv-sr-only">
            {`Account menu for ${session.displayName}, ${session.activeOrgName}, vault ${unlocked ? 'unlocked' : 'locked'}`}
          </span>
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          sideOffset={8}
          align="end"
          className="z-50 w-64 rounded-[var(--radius-card)] border border-border bg-surface-raised p-1.5 shadow-2xl"
        >
          <div className="px-2.5 py-2">
            <p className="truncate text-compact font-medium text-fg">{session.displayName}</p>
            {/* Email addresses are plaintext operational data (docs/12 §4). */}
            <p className="truncate text-label text-fg-muted">{session.email}</p>
            <p className="mt-1.5 truncate text-label text-fg-muted">
              {`${session.activeOrgName} · ${session.activeOrgKind === 'method' ? 'Method organisation' : 'Client organisation'}`}
            </p>
          </div>

          <DropdownMenu.Separator className="my-1 h-px bg-hairline" />

          <MenuItem
            icon="lock"
            label="Lock vault now"
            disabled={!unlocked}
            onSelect={() => {
              lockNow('user_requested');
            }}
          />
          <MenuItem
            icon="user"
            label="Profile"
            hint="Not in this slice"
            onSelect={() => {
              void navigate({ to: '/settings/profile' });
            }}
          />
          <MenuItem
            icon="key"
            label="Devices & sessions"
            hint="Not in this slice"
            onSelect={() => {
              void navigate({ to: '/settings/devices' });
            }}
          />

          <DropdownMenu.Separator className="my-1 h-px bg-hairline" />

          <MenuItem
            icon="unlock"
            label="Sign out"
            onSelect={() => {
              // Lock first. Zeroisation must not depend on the sign-out request succeeding.
              lockNow('user_requested');
              clearOwnedPreferences();
              mockSignOut();
              void navigate({ to: '/auth/sign-in' });
            }}
          />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function MenuItem({
  icon,
  label,
  hint,
  disabled = false,
  onSelect,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  label: string;
  hint?: string;
  disabled?: boolean;
  onSelect: () => void;
}): ReactNode {
  return (
    <DropdownMenu.Item
      disabled={disabled}
      onSelect={onSelect}
      className="flex h-9 cursor-pointer items-center gap-2.5 rounded-[var(--radius-control)] px-2.5 text-compact text-fg-secondary outline-none data-[disabled]:cursor-not-allowed data-[highlighted]:bg-surface-hover data-[disabled]:text-fg-disabled data-[highlighted]:text-fg"
    >
      <Icon name={icon} size={16} />
      <span>{label}</span>
      {hint !== undefined ? <span className="ml-auto text-label text-fg-muted">{hint}</span> : null}
    </DropdownMenu.Item>
  );
}
