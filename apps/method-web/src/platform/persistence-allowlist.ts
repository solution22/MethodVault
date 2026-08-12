/**
 * THE ONLY MODULE IN THIS APPLICATION PERMITTED TO TOUCH A BROWSER PERSISTENCE API.
 *
 * eslint.config.js bans localStorage, sessionStorage, indexedDB and caches everywhere else, in
 * every syntactic form. This file is the single allowlisted exception, and it is deliberately
 * tiny so that reviewing "what does Method Vault write to disk?" is a two-minute job.
 *
 * WHAT IT STORES: one boolean. Whether the sidebar is collapsed.
 * WHAT IT WILL NEVER STORE: anything derived from vault content, any identifier that is not
 * already in the URL, any session or device material, any timestamp that could reconstruct
 * activity, and any value that did not come from the closed enum below.
 *
 * The value allowlist is not decoration. The realistic failure is not someone deciding to store
 * a password here — it is someone generalising this into `set(key, value)` and a caller passing
 * something richer than they meant to. A closed key set with a closed value grammar makes that
 * generalisation impossible without editing this file, which requires @frontend + @security
 * review under CODEOWNERS.
 *
 * Related decisions:
 *   - IndexedDB DOES hold the non-extractable device keypair (plan §3), but that is created and
 *     read by @mv/crypto, never by UI code, and a non-extractable CryptoKey cannot be read out
 *     even by code that reaches it.
 *   - Decision D4 (local ciphertext cache) is still OPEN. If it lands, it does NOT belong here —
 *     it needs its own reviewed module, its own ADR, and its own entry in the canary scan.
 */

const NAMESPACE = 'mv.ui.';

/** Closed key set. Adding one is a reviewed change to this file. */
const KEYS = {
  sidebarCollapsed: 'sidebar-collapsed',
} as const;

type PreferenceKey = keyof typeof KEYS;

/** Closed value grammar: '0' or '1'. Nothing else can be written, and nothing else is trusted. */
const VALUE_RE = /^[01]$/;

function storage(): Storage | null {
  try {
    // Safari private mode and hardened profiles throw on access, not on use.
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readBooleanPreference(key: PreferenceKey, fallback: boolean): boolean {
  const store = storage();
  if (store === null) return fallback;
  let raw: string | null;
  try {
    raw = store.getItem(NAMESPACE + KEYS[key]);
  } catch {
    return fallback;
  }
  if (raw === null || !VALUE_RE.test(raw)) return fallback;
  return raw === '1';
}

export function writeBooleanPreference(key: PreferenceKey, value: boolean): void {
  const store = storage();
  if (store === null) return;
  try {
    store.setItem(NAMESPACE + KEYS[key], value ? '1' : '0');
  } catch {
    // Quota or a blocked origin. A UI preference is never worth an error path.
  }
}

/**
 * Removes every key this module owns.
 *
 * Called on sign-out. It is not a security control — there is nothing sensitive to remove — but
 * leaving per-user UI state behind on a shared machine after sign-out is a small surprise, and
 * the sweep also gives QA a positive assertion that the namespace is empty post-logout.
 */
export function clearOwnedPreferences(): void {
  const store = storage();
  if (store === null) return;
  try {
    for (const suffix of Object.values(KEYS)) store.removeItem(NAMESPACE + suffix);
  } catch {
    /* ignore */
  }
}

/**
 * Diagnostic for QA: every localStorage key currently present, so the post-lock and post-logout
 * storage sweeps (criteria 7 and 12) can assert that nothing outside `mv.ui.*` exists and that
 * every `mv.ui.*` value matches the grammar above.
 */
export function inspectAllStorageKeysForAudit(): readonly { key: string; owned: boolean; valueShape: string }[] {
  const store = storage();
  if (store === null) return [];
  const rows: { key: string; owned: boolean; valueShape: string }[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (key === null) continue;
    const value = store.getItem(key) ?? '';
    rows.push({
      key,
      owned: key.startsWith(NAMESPACE),
      // The SHAPE, never the value — this function's output goes into test reports.
      valueShape: `${String(value.length)} chars, matchesAllowlist=${String(VALUE_RE.test(value))}`,
    });
  }
  return rows;
}
