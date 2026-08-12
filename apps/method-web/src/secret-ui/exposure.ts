/**
 * Exposure events — STUB.
 *
 * Plan §7: exposure_events (reveal, copy, export, TOTP view) are "written SYNCHRONOUSLY INSIDE
 * the operation's transaction and chained into the audit log — they are the input to offboarding
 * rotation triage, and the most security-relevant event in the product must not be the one that
 * silently drops."
 *
 * That has a hard consequence for this UI which wave 2 must honour and which is easy to get
 * backwards: THE DISCLOSURE MUST NOT HAPPEN UNTIL THE EVENT IS RECORDED. Reveal, copy, launch and
 * read-aloud each need the server round-trip to SUCCEED first; if it fails, the affordance fails
 * closed and the user sees why. An optimistic reveal with a fire-and-forget audit write is the
 * exact failure plan §7 is warning about, and it is the natural thing to build.
 *
 * Today: an in-memory list, so the shell's call sites are in the right places and QA can assert
 * that every disclosure affordance attempts one.
 */
import { now } from '@/lib/clock';
import { correlationId } from '@/lib/ids';
import type { ItemId, VaultId } from '@/types/pending';

/**
 * NOTE FOR @mv/contracts: `launch` and `read_aloud` are NOT in plan §7's list (reveal, copy,
 * export, TOTP view). Both must be added:
 *   - `launch` copies the password, so it discloses exactly as much as `copy`.
 *   - `read_aloud` (decision D6) speaks the password, so it discloses exactly as much as `reveal`.
 * If they are not first-class kinds, offboarding rotation triage will under-count exposures for
 * screen-reader users specifically, which is both a security gap and a discrimination problem.
 */
export type ExposureKind = 'reveal' | 'copy' | 'export' | 'view_totp' | 'launch' | 'read_aloud';

export interface ExposureIntent {
  readonly kind: ExposureKind;
  readonly vaultId: VaultId;
  readonly itemId: ItemId;
  /** Which field was exposed. The field ID, never the value and never the label's content. */
  readonly fieldId: string;
}

export interface RecordedExposure extends ExposureIntent {
  readonly atMs: number;
  readonly correlationId: string;
}

const recorded: RecordedExposure[] = [];

export function getRecordedExposures(): readonly RecordedExposure[] {
  return recorded;
}

export type ExposureResult =
  | { readonly ok: true; readonly correlationId: string }
  | { readonly ok: false; readonly reason: 'audit_unavailable' | 'step_up_required' | 'denied' };

/**
 * Wave 2: POST the exposure and await it. Returning a rejection here MUST block the disclosure.
 */
export async function recordExposure(intent: ExposureIntent): Promise<ExposureResult> {
  const id = correlationId();
  recorded.push({ ...intent, atMs: now(), correlationId: id });
  await Promise.resolve();
  return { ok: true, correlationId: id };
}
