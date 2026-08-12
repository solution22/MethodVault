/**
 * "Launch site" — the replacement for the mockups' "Launch & autofill".
 *
 * docs/12-ui-reference.md §5.1 (decision D1, ADR 0012): the browser extension is out of MVP, and
 * "a web page cannot type into another origin". The mockup's button promised something the
 * product cannot do. The honest affordance opens the URL and copies the password, says exactly
 * that, and records an exposure event — because copying a password to the clipboard IS a
 * disclosure regardless of what happens next.
 *
 * This is the only module permitted to call window.open (eslint.config.js).
 */
import type { ItemId } from '@/types/pending';

export type LaunchOutcome = 'opened' | 'blocked_by_browser' | 'rejected_scheme';

/**
 * Opens `url` in a new tab with the opener relationship severed.
 *
 * `noopener` matters here specifically: without it the opened page gets a live `window.opener`
 * handle onto an UNLOCKED Method Vault tab. Same-origin policy stops it reading our DOM, but it
 * can still navigate us (reverse tabnabbing) — to a convincing "your session expired, re-enter
 * your master password" page. COOP: same-origin already breaks the handle at the browser level;
 * this is the second, older control that works even if a header is dropped at the edge.
 */
export function launchSite(url: string): LaunchOutcome {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'rejected_scheme';
  }

  // Scheme allowlist, not a denylist. javascript:, data:, blob:, file: and vbscript: are all
  // script-execution or local-disclosure vectors when handed to window.open.
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return 'rejected_scheme';
  }

  const opened = window.open(parsed.href, '_blank', 'noopener,noreferrer');
  // Popup blockers return null. The UI must tell the user rather than silently doing nothing.
  return opened === null ? 'blocked_by_browser' : 'opened';
}

/**
 * The audit intent that accompanies a launch. Wave 2 sends this to POST /exposure-events; today
 * it is returned so the caller can hand it to the stub emitter in src/secret-ui/exposure.ts.
 *
 * NOTE FOR BACKEND: `launch` is a NEW ExposureEventKind that does not appear in plan §7's list
 * (reveal, copy, export, TOTP view). It must be added, because a launch copies the password and
 * is therefore exactly as disclosing as a copy.
 */
export function launchExposureIntent(itemId: ItemId): { itemId: ItemId; kind: 'launch' } {
  return { itemId, kind: 'launch' };
}
