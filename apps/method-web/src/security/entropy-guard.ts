/**
 * Dev-mode runtime guard: nothing that looks like a secret may appear in a URL or in route state.
 *
 * The static controls are the real ones — validated search params (plan §3: "Typed, validated
 * search params make 'no secrets in URLs' enforceable rather than aspirational") and loaders that
 * never hold plaintext (plan §8). This guard exists because static controls only cover the code
 * you wrote deliberately. It catches the accident: a debug param left in, a filter box wired to
 * the URL, an id that turned out to be a token, a redirect that carried a fragment through.
 *
 * It runs in dev only. `__MV_DEV__` folds to false in production and the whole module is dropped.
 * That is deliberate: a heuristic that can throw must never be able to take down a user's
 * session, and in production the same job is done by the CI canary scan (plan §10), which is a
 * proof over a known value rather than a guess about an unknown one.
 */

const MIN_SUSPICIOUS_LENGTH = 16;

/** Shannon entropy in bits per character. */
function shannonBitsPerChar(value: string): number {
  const counts = new Map<string, number>();
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX_RE = /^[0-9a-f]+$/i;
const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Values that are legitimately high-entropy and legitimately belong in a URL.
 *
 * A UUID is 122 bits and trips every honest detector. Plan §9 puts ids in the URL by design
 * ("the client derives them from the URL it called") and keeps envelopes out of it, so UUIDs
 * must be allowed or the guard fires on every navigation and gets switched off within a day —
 * which is the actual failure mode of tools like this.
 */
function isAllowlisted(value: string): boolean {
  if (UUID_RE.test(value)) return true;
  // Short hex is a colour, a version, a hash prefix.
  if (value.length < MIN_SUSPICIOUS_LENGTH) return true;
  // Route slugs and known enum values: lowercase words joined by - or _ .
  if (/^[a-z0-9]+([-_][a-z0-9]+)*$/.test(value) && shannonBitsPerChar(value) < 3.9) return true;
  return false;
}

export interface EntropyFinding {
  readonly value: string;
  readonly reason: 'base64url' | 'hex' | 'high-entropy';
  readonly bitsPerChar: number;
}

/**
 * @returns a finding if `value` looks like key material, ciphertext, a token or a password.
 *
 * False positives are acceptable and false negatives are not, but a guard that fires constantly
 * gets disabled, so the thresholds are tuned to catch the realistic shapes: base64url envelope
 * fragments, hex keys, and anything with the character mix of a generated password.
 */
export function detectSecretLike(value: string): EntropyFinding | null {
  if (typeof value !== 'string' || isAllowlisted(value)) return null;

  const bits = shannonBitsPerChar(value);

  // A 32-byte key or nonce in hex is 64 chars of [0-9a-f].
  if (value.length >= 32 && HEX_RE.test(value)) {
    return { value, reason: 'hex', bitsPerChar: bits };
  }

  // An envelope, a wrapped key or a session token in base64/base64url.
  if (value.length >= 24 && (BASE64URL_RE.test(value) || BASE64_RE.test(value)) && bits >= 3.5) {
    return { value, reason: 'base64url', bitsPerChar: bits };
  }

  // A generated password: mixed classes, no dictionary structure.
  const classes =
    Number(/[a-z]/.test(value)) +
    Number(/[A-Z]/.test(value)) +
    Number(/[0-9]/.test(value)) +
    Number(/[^A-Za-z0-9]/.test(value));
  if (classes >= 3 && bits >= 3.6) {
    return { value, reason: 'high-entropy', bitsPerChar: bits };
  }

  return null;
}

/**
 * Fails loudly.
 *
 * The message deliberately does NOT include the offending value — a guard that prints the secret
 * it caught into the console has moved the leak, not stopped it. It prints the location, the
 * length and the reason, which is enough to find it.
 */
export function assertNotSecretLike(value: unknown, context: string): void {
  if (!__MV_DEV__ || typeof value !== 'string') return;
  const finding = detectSecretLike(value);
  if (finding === null) return;

  throw new Error(
    `[mv/entropy-guard] A high-entropy value reached ${context}. ` +
      `reason=${finding.reason} length=${String(finding.value.length)} ` +
      `bits/char=${finding.bitsPerChar.toFixed(2)}. ` +
      'Value withheld. Secrets must never enter a URL, a search param or route state ' +
      '(docs/07, docs/11 §8). If this is a legitimate opaque identifier, make it a UUID.',
  );
}

/** Walks an object graph — used on the whole search-param object after schema parsing. */
export function assertNoSecretLikeDeep(value: unknown, context: string, depth = 0): void {
  if (!__MV_DEV__ || depth > 6) return;
  if (typeof value === 'string') {
    assertNotSecretLike(value, context);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      assertNoSecretLikeDeep(entry, `${context}[${String(index)}]`, depth + 1);
    });
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      assertNoSecretLikeDeep(entry, `${context}.${key}`, depth + 1);
    }
  }
}

/**
 * Installs the guard over every mechanism that can change the URL.
 *
 * Three surfaces, because the router is not the only one:
 *   1. history.pushState / replaceState — patched, so a direct History call (banned by lint, but
 *      a dependency could make one) is still caught.
 *   2. hashchange / popstate — catches a fragment arriving from a redirect or a paste. The
 *      fragment never reaches the server, which is exactly why people put tokens there and
 *      exactly why it still counts as a leak: it lands in browser history and in the referrer
 *      chain of anything the page opens.
 *   3. An explicit check of the initial location at boot.
 */
export function installUrlEntropyGuard(): void {
  if (!__MV_DEV__) return;

  const inspect = (href: string, source: string): void => {
    let url: URL;
    try {
      url = new URL(href, window.location.origin);
    } catch {
      return;
    }
    for (const segment of url.pathname.split('/')) {
      if (segment.length > 0) assertNotSecretLike(decodeURIComponent(segment), `${source} path segment`);
    }
    for (const [key, value] of url.searchParams) {
      assertNotSecretLike(value, `${source} search param "${key}"`);
    }
    if (url.hash.length > 1) {
      // Treat the whole fragment as one value AND split it, since a fragment is often k=v pairs.
      const raw = url.hash.slice(1);
      assertNotSecretLike(decodeURIComponent(raw), `${source} URL fragment`);
      for (const pair of raw.split('&')) {
        const eq = pair.indexOf('=');
        if (eq > 0) assertNotSecretLike(decodeURIComponent(pair.slice(eq + 1)), `${source} fragment key "${pair.slice(0, eq)}"`);
      }
    }
  };

  inspect(window.location.href, 'the initial URL');

  const patch = (method: 'pushState' | 'replaceState'): void => {
    const original = history[method].bind(history);
    history[method] = function patched(data: unknown, unused: string, url?: string | URL | null): void {
      if (url != null) inspect(String(url), `history.${method}`);
      assertNoSecretLikeDeep(data, `history.${method} state`);
      original(data, unused, url ?? null);
    };
  };
  patch('pushState');
  patch('replaceState');

  window.addEventListener('popstate', () => {
    inspect(window.location.href, 'popstate');
  });
  window.addEventListener('hashchange', () => {
    inspect(window.location.href, 'hashchange');
  });
}
