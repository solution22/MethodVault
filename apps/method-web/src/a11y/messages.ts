/**
 * The announcement catalogue.
 *
 * Two reasons this is a closed catalogue rather than `announce(someString)`:
 *
 * 1. SECURITY. Slice 1 criterion 29: "no live-region string contains any substring of the
 *    secret". A free-string API makes that a code-review promise. A catalogue makes it a
 *    property of the type system — you cannot announce a secret because there is no message
 *    that takes arbitrary text, and the only parameters permitted are numbers and values drawn
 *    from closed unions.
 *
 * 2. ACCESSIBILITY. Plan §8: "Server text is {messageId, params}, never prose — the client owns
 *    wording, localisation and screen-reader phrasing." Screen-reader phrasing is genuinely
 *    different from visual phrasing ("Copied" on a button vs "Username copied to clipboard,
 *    clipboard clearing is not guaranteed" in a live region) and it needs to live somewhere
 *    that a specialist can review in one pass.
 *
 * `politeness` is part of the message, not the call site, so the same event cannot be polite in
 * one component and assertive in another.
 */

export type Politeness = 'polite' | 'assertive';

/** The only free-ish parameter type. Numbers, and labels from a closed set. */
export type FieldLabel = 'Username' | 'Password' | 'TOTP code' | 'Note' | 'API key' | 'Licence key';

export interface AnnouncementDefinition {
  readonly politeness: Politeness;
  readonly render: (params: never) => string;
}

/* eslint-disable @typescript-eslint/no-unsafe-assignment -- the catalogue is typed via ANNOUNCEMENTS below */

export const ANNOUNCEMENTS = {
  /* --- secret disclosure ------------------------------------------------------------- */

  /**
   * The reveal announcement. It states the LENGTH and never the content — plan §8: "Revealed
   * glyphs are aria-hidden; the screen reader hears 'Password shown on screen, 18 characters',
   * never the characters."
   */
  'secret.revealed': {
    politeness: 'assertive' as const,
    render: (p: { label: FieldLabel; characters: number; seconds: number }) =>
      `${p.label} shown on screen, ${String(p.characters)} characters. It will hide automatically in ${String(p.seconds)} seconds.`,
  },
  'secret.hidden': {
    politeness: 'polite' as const,
    render: (p: { label: FieldLabel }) => `${p.label} hidden.`,
  },
  'secret.hiddenOnBackground': {
    politeness: 'polite' as const,
    render: (p: { label: FieldLabel }) =>
      `${p.label} hidden because this tab moved to the background.`,
  },
  'secret.autoHideWarning': {
    politeness: 'polite' as const,
    render: (p: { label: FieldLabel; seconds: number }) =>
      `${p.label} hides in ${String(p.seconds)} seconds.`,
  },

  /**
   * Clipboard. The caveat is IN the announcement, not only in a tooltip, because a screen-reader
   * user gets no tooltip. docs/12 §5.4: "Clipboard copy must be labelled best-effort."
   */
  'clipboard.copied': {
    politeness: 'assertive' as const,
    render: (p: { label: FieldLabel; seconds: number }) =>
      `${p.label} copied. We will try to overwrite the clipboard in ${String(p.seconds)} seconds, but your browser and operating system may keep a copy. Paste it now and clear it yourself if you can.`,
  },
  'clipboard.clearAttempted': {
    politeness: 'polite' as const,
    render: (p: { label: FieldLabel }) => `Attempted to clear ${p.label} from the clipboard.`,
  },
  'clipboard.clearFailed': {
    politeness: 'polite' as const,
    render: (p: { label: FieldLabel }) =>
      `Could not overwrite the clipboard for ${p.label}. Clear it manually.`,
  },
  'clipboard.unavailable': {
    politeness: 'assertive' as const,
    render: () => 'Copying is not available in this browser. Use reveal, or read the value aloud.',
  },

  /**
   * Read aloud (decision D6). The announcement confirms the ACTION; the characters themselves go
   * through a separate, single-use element — see src/secret-ui/read-aloud.ts for why, and for the
   * phonetic transformation that keeps criterion 29 literally true.
   */
  'readAloud.started': {
    politeness: 'assertive' as const,
    render: (p: { label: FieldLabel; characters: number }) =>
      `Reading ${p.label} aloud, ${String(p.characters)} characters, one at a time. Press Escape to stop.`,
  },
  'readAloud.stopped': {
    politeness: 'assertive' as const,
    render: (p: { label: FieldLabel }) => `Stopped reading ${p.label}.`,
  },
  'readAloud.finished': {
    politeness: 'polite' as const,
    render: (p: { label: FieldLabel }) => `Finished reading ${p.label}.`,
  },

  'launch.opened': {
    politeness: 'polite' as const,
    render: (p: { label: FieldLabel }) =>
      `Site opened in a new tab and ${p.label} copied to the clipboard.`,
  },
  'launch.blocked': {
    politeness: 'assertive' as const,
    render: () => 'Your browser blocked the new tab. Nothing was copied.',
  },

  /* --- lock ------------------------------------------------------------------------- */

  /**
   * SC 2.4.11 Focus Not Obscured: the warning is rendered as an in-flow banner at the top of the
   * main region, never as an overlay over the focused control. See <IdleWarningBanner>.
   */
  'lock.idleWarning': {
    politeness: 'assertive' as const,
    render: (p: { seconds: number }) =>
      `Your vault locks in ${String(p.seconds)} seconds because of inactivity. Press any key to stay unlocked.`,
  },
  'lock.locked': {
    politeness: 'assertive' as const,
    render: () => 'Vault locked. Your credentials are no longer readable on this device.',
  },
  'lock.unlocked': {
    politeness: 'polite' as const,
    render: () => 'Vault unlocked.',
  },
  'lock.unlockFailed': {
    politeness: 'assertive' as const,
    render: () => 'That master password did not unlock the vault. Try again.',
  },
  'lock.revoked': {
    politeness: 'assertive' as const,
    render: () =>
      'Your session was revoked. Re-entering your master password will not restore it; sign in again.',
  },

  /* --- navigation and generic UI ------------------------------------------------------ */

  'nav.routeChanged': {
    politeness: 'polite' as const,
    render: (p: { title: string }) => `${p.title}. Page loaded.`,
  },
  'list.filtered': {
    politeness: 'polite' as const,
    render: (p: { shown: number; total: number }) =>
      `Showing ${String(p.shown)} of ${String(p.total)}.`,
  },
  'drawer.opened': {
    politeness: 'polite' as const,
    render: (p: { title: string }) => `${p.title} details panel opened.`,
  },
  'drawer.closed': {
    politeness: 'polite' as const,
    render: () => 'Details panel closed.',
  },
  'wizard.step': {
    politeness: 'polite' as const,
    render: (p: { index: number; total: number; title: string }) =>
      `Step ${String(p.index)} of ${String(p.total)}, ${p.title}.`,
  },
  'error.boundary': {
    politeness: 'assertive' as const,
    render: (p: { code: string }) =>
      `Something went wrong. Error code ${p.code}. The details are on screen.`,
  },
  'stepUp.required': {
    politeness: 'assertive' as const,
    render: () => 'Re-enter your master password to continue.',
  },
} as const;

/* eslint-enable @typescript-eslint/no-unsafe-assignment */

export type AnnouncementId = keyof typeof ANNOUNCEMENTS;

export type AnnouncementParams<K extends AnnouncementId> =
  (typeof ANNOUNCEMENTS)[K]['render'] extends (params: infer P) => string ? P : never;

export function renderAnnouncement<K extends AnnouncementId>(
  id: K,
  params: AnnouncementParams<K>,
): { text: string; politeness: Politeness } {
  const definition = ANNOUNCEMENTS[id];
  const render = definition.render as (p: AnnouncementParams<K>) => string;
  return { text: render(params), politeness: definition.politeness };
}
