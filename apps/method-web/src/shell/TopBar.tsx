/**
 * The top bar from mockup 1: global search, notification bell, user menu.
 *
 * ============================================================================================
 * THE SEARCH FIELD IS NOT WIRED, AND THAT IS A DESIGN CONSTRAINT, NOT AN OMISSION
 * ============================================================================================
 * Every vault name, credential name, username and URL in the mockups is class-1/class-2
 * ciphertext (docs/12 §4). The server cannot match on any of it. Plan §8 specifies the real
 * mechanism: an index over `HMAC(sessionIndexKey, NFKC-casefold(token))` truncated to 8 bytes,
 * with 2–8 character prefixes indexed separately, built in the crypto worker, zeroed on lock, and
 * never posted wholesale to the main thread. Infix search is lost and that is accepted.
 *
 * None of that can exist before @mv/crypto. So the field renders, is fully keyboard accessible,
 * and says plainly that it is not connected — rather than silently returning nothing, which is
 * indistinguishable from "no results" and would be a false impression of a working feature.
 *
 * Two further constraints for whoever wires it:
 *   - The query MUST NOT go into the URL. It is a plaintext fragment of a credential name. That
 *     is why this is component state and why the dev entropy guard watches the address bar.
 *   - Above ~25k items, degrade to server-side facet filtering on plaintext operational fields
 *     only, WITH EXPLICIT UI DISCLOSURE of what the server learns, and never silently return
 *     partial results (plan §8, R10).
 */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from '@/components/ui/Icon';
import { NotificationBell } from './NotificationBell';
import { UserMenu } from './UserMenu';

export function TopBar({ searchPlaceholder = 'Search vaults or credentials' }: { searchPlaceholder?: string }): ReactNode {
  const [query, setQuery] = useState('');

  return (
    <header className="flex h-[var(--spacing-topbar)] shrink-0 items-center gap-3 border-b border-hairline bg-canvas px-4">
      <search className="min-w-0 flex-1">
        <div className="relative max-w-xl">
          <Icon
            name="search"
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-muted"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => {
              // Component state ONLY. Never a search param — see the header comment.
              setQuery(event.target.value);
            }}
            placeholder={searchPlaceholder}
            aria-label="Search vaults or credentials"
            aria-describedby="mv-search-status"
            autoComplete="off"
            spellCheck={false}
            className="h-9 w-full rounded-[var(--radius-control)] border border-border-strong bg-surface pl-9 pr-3 text-body text-fg placeholder:text-fg-disabled"
          />
        </div>
        <p id="mv-search-status" className="mv-sr-only">
          Search is not connected in this build. Credential names are encrypted, so matching runs
          on this device against a hashed token index that has not been built yet.
        </p>
      </search>

      <NotificationBell count={0} />
      <UserMenu />
    </header>
  );
}
