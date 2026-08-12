/**
 * Initials avatar.
 *
 * The mockups use photographic avatars. This build renders INITIALS ONLY, for two reasons that
 * are both security rather than taste:
 *
 *   1. `img-src 'self' blob:` excludes `data:` on purpose and permits no third-party origin, so
 *      a Gravatar, an S3 avatar bucket or an inlined data URI are all unavailable without
 *      widening the CSP. Widening `img-src` for decoration is a bad trade in a product whose top
 *      risk is a hostile bundle.
 *   2. A remote avatar URL is a per-render outbound request keyed to a user identity — an
 *      unintended presence and activity signal to whoever serves it.
 *
 * Display names and email addresses ARE plaintext (docs/12 §4), so the initials themselves leak
 * nothing that the row beside them does not already show.
 *
 * The avatar is decorative: the person's name is always rendered as text nearby, so the element
 * is aria-hidden and the stack exposes a single text summary instead of N unlabelled circles.
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/**
 * Deterministic hue from the name so the same person is the same colour everywhere. Not a hash
 * anyone should rely on; it is presentation only.
 */
function hue(name: string): number {
  let acc = 0;
  for (const char of name) acc = (acc * 31 + char.charCodeAt(0)) % 360;
  return acc;
}

export function Avatar({ name, size = 28 }: { name: string; size?: number }): ReactNode {
  return (
    <span
      aria-hidden="true"
      className="grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.38),
        // An inline style attribute — permitted by style-src-attr 'unsafe-inline', which is
        // already required for Radix. A generated utility class per hue is not possible.
        backgroundColor: `oklch(0.55 0.13 ${String(hue(name))})`,
      }}
    >
      {initials(name)}
    </span>
  );
}

/**
 * Overlapping avatar stack with a "+N" overflow chip (mockups 1, 2, 3, 4, 6).
 *
 * One text alternative for the whole stack. Ten aria-hidden circles plus one sentence is far
 * better than eleven separately announced images.
 */
export function AvatarStack({
  names,
  max = 4,
  size = 26,
}: {
  names: readonly string[];
  max?: number;
  size?: number;
}): ReactNode {
  const shown = names.slice(0, max);
  const overflow = names.length - shown.length;
  return (
    <span className="flex items-center">
      <span className="flex -space-x-2">
        {shown.map((name) => (
          <span key={name} className="rounded-full ring-2 ring-surface">
            <Avatar name={name} size={size} />
          </span>
        ))}
        {overflow > 0 ? (
          <span
            aria-hidden="true"
            className={cn(
              'grid place-items-center rounded-full bg-surface-hover text-label font-semibold',
              'text-fg-secondary ring-2 ring-surface',
            )}
            style={{ width: size, height: size }}
          >
            {`+${String(overflow)}`}
          </span>
        ) : null}
      </span>
      <span className="mv-sr-only">
        {names.length === 0
          ? 'No people'
          : `${String(names.length)} people: ${names.slice(0, max).join(', ')}${
              overflow > 0 ? ` and ${String(overflow)} more` : ''
            }`}
      </span>
    </span>
  );
}
