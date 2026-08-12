/**
 * Inline SVG icon set.
 *
 * No icon library, and no icon font. Three reasons, in order of importance:
 *   1. `img-src` excludes `data:` on purpose (security-headers.ts), and `font-src` is 'self', so
 *      the usual escape hatches are closed anyway.
 *   2. Plan §12 lists supply-chain compromise as a critical risk with "dependency budget" as a
 *      mitigation. An icon package is thousands of files nobody reads, shipped into a product
 *      whose top risk is a hostile bundle.
 *   3. Every status in this product must be icon AND text (docs/07, docs/12 §2). Owning the set
 *      means the icon that pairs with each status token is fixed here rather than chosen
 *      per-screen.
 *
 * All icons are 24×24, 1.5px stroke, currentColor. They are `aria-hidden` by default because the
 * adjacent text is the accessible name; pass `title` only for the rare standalone case, and
 * prefer an `aria-label` on the button instead.
 */
import type { ReactNode } from 'react';

export type IconName =
  | 'home'
  | 'vault'
  | 'clients'
  | 'teams'
  | 'requests'
  | 'activity'
  | 'security'
  | 'search'
  | 'bell'
  | 'chevron-down'
  | 'chevron-right'
  | 'chevron-left'
  | 'chevrons-left'
  | 'eye'
  | 'eye-off'
  | 'copy'
  | 'check'
  | 'check-circle'
  | 'alert-triangle'
  | 'alert-octagon'
  | 'shield-check'
  | 'shield-off'
  | 'clock'
  | 'rotate'
  | 'x'
  | 'plus'
  | 'speaker'
  | 'lock'
  | 'unlock'
  | 'external-link'
  | 'more'
  | 'info'
  | 'key'
  | 'user'
  | 'minus-circle';

const PATHS: Readonly<Record<IconName, ReactNode>> = {
  home: <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />,
  vault: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 15.2V18" />
    </>
  ),
  clients: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20a6 6 0 0 1 12 0" />
      <path d="M16 5.2a3 3 0 0 1 0 5.6M17 14.2A6 6 0 0 1 21 20" />
    </>
  ),
  teams: (
    <>
      <circle cx="8" cy="9" r="2.6" />
      <circle cx="16" cy="9" r="2.6" />
      <path d="M2.5 19a5.5 5.5 0 0 1 11 0M13 19a5.5 5.5 0 0 1 8.5-4.6" />
    </>
  ),
  requests: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </>
  ),
  activity: <path d="M3 12h4l3 7 4-14 3 7h4" />,
  security: <path d="M12 3l8 3v6c0 4.6-3.2 8.1-8 9-4.8-.9-8-4.4-8-9V6z" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>
  ),
  bell: (
    <>
      <path d="M18 15V10a6 6 0 1 0-12 0v5l-1.5 3h15z" />
      <path d="M10 21h4" />
    </>
  ),
  'chevron-down': <path d="m6 9 6 6 6-6" />,
  'chevron-right': <path d="m9 6 6 6-6 6" />,
  'chevron-left': <path d="m15 6-6 6 6 6" />,
  'chevrons-left': <path d="m11 6-6 6 6 6M19 6l-6 6 6 6" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  'eye-off': (
    <>
      <path d="M4 4l16 16" />
      <path d="M9.9 5.9A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3.3 4.1M6.4 7.7A17 17 0 0 0 2.5 12S6 18.5 12 18.5c1 0 2-.2 2.8-.5" />
      <path d="M9.9 10.2a3 3 0 0 0 4 4.1" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v1" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7" />,
  'check-circle': (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12.2 2.4 2.4 4.6-5" />
    </>
  ),
  'alert-triangle': (
    <>
      <path d="M12 4.5 21 19.5H3z" />
      <path d="M12 10v4M12 17h.01" />
    </>
  ),
  'alert-octagon': (
    <>
      <path d="M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3z" />
      <path d="M12 8v4.5M12 16h.01" />
    </>
  ),
  'shield-check': (
    <>
      <path d="M12 3l8 3v6c0 4.6-3.2 8.1-8 9-4.8-.9-8-4.4-8-9V6z" />
      <path d="m8.8 12.2 2.2 2.2 4.2-4.4" />
    </>
  ),
  'shield-off': (
    <>
      <path d="M12 3l8 3v6c0 4.6-3.2 8.1-8 9-4.8-.9-8-4.4-8-9V6z" />
      <path d="M9 9h6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 1.8" />
    </>
  ),
  rotate: (
    <>
      <path d="M20 12a8 8 0 1 1-2.6-5.9" />
      <path d="M20 4v4.5h-4.5" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  speaker: (
    <>
      <path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z" />
      <path d="M15.5 9.2a4 4 0 0 1 0 5.6M18 6.7a7.5 7.5 0 0 1 0 10.6" />
    </>
  ),
  lock: (
    <>
      <rect x="4.5" y="10.5" width="15" height="9.5" rx="2" />
      <path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" />
    </>
  ),
  unlock: (
    <>
      <rect x="4.5" y="10.5" width="15" height="9.5" rx="2" />
      <path d="M8 10.5V7.8a4 4 0 0 1 7.6-1.7" />
    </>
  ),
  'external-link': (
    <>
      <path d="M14 4h6v6" />
      <path d="M20 4 11 13" />
      <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </>
  ),
  more: (
    <>
      <circle cx="12" cy="5.5" r="1.4" />
      <circle cx="12" cy="12" r="1.4" />
      <circle cx="12" cy="18.5" r="1.4" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 8h.01" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="12" r="3.5" />
      <path d="M11.5 12H21M18 12v3M15 12v2.2" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.4" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </>
  ),
  'minus-circle': (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 12h7" />
    </>
  ),
};

export interface IconProps {
  readonly name: IconName;
  readonly size?: number;
  readonly className?: string;
  /**
   * Only for a genuinely standalone icon with no adjacent text and no labelled parent. Prefer
   * putting aria-label on the interactive element; a <title> inside an SVG is announced
   * inconsistently across screen readers.
   */
  readonly title?: string;
}

export function Icon({ name, size = 18, className, title }: IconProps): ReactNode {
  const labelled = title !== undefined;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={labelled ? undefined : true}
      role={labelled ? 'img' : undefined}
      focusable="false"
    >
      {labelled ? <title>{title}</title> : null}
      {PATHS[name]}
    </svg>
  );
}
