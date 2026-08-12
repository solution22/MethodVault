/**
 * Identifier generation.
 *
 * Every random value in this application comes from the platform CSPRNG. Math.random is banned
 * app-wide by eslint.config.js — plan §5.1 makes it a build failure in the crypto path, and it
 * is banned everywhere else so nothing can drift into that path later.
 *
 * `crypto.randomUUID()` requires a secure context, which is guaranteed: the app is served over
 * HTTPS in every environment and over http://localhost in dev, both of which qualify.
 */

/** A correlation id for an error, a request or an exposure event. Never derived from content. */
export function correlationId(): string {
  return crypto.randomUUID();
}

/**
 * A stable DOM id for aria-labelledby / aria-describedby / <label for>.
 *
 * React 19's useId is preferred inside components; this exists for the handful of places that
 * need an id outside a render (the read-aloud surface, the live-region buffer).
 */
export function domId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Used by the router's search-param validators and by the entropy guard's allowlist.
 *
 * A UUID is 122 bits of entropy and would trip any honest high-entropy detector, so the guard
 * has to be able to recognise one. That is safe because a UUID is an opaque database identifier
 * carrying no secret material — plan §9 is explicit that ids belong in the URL and envelopes do
 * not.
 */
export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}
