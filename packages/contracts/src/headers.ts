/**
 * Header names — FROZEN.
 *
 * Header *names* are matched case-insensitively by HTTP, but they are compared
 * as literals in tests, proxies and the leak scanner, so the canonical casing
 * below is the contract. Never put a secret, a token, or ciphertext in a
 * header: headers are logged by every intermediary in the path.
 */

/** Monotonic per (user, org). A bump invalidates cached capability masks. It must NEVER lock the vault (plan §9). */
export const MV_ACCESS_GENERATION = "MV-Access-Generation" as const;

/** Server wall clock, RFC 3339 with `Z`. Sole input to TOTP skew correction; the client's own clock is not trusted. */
export const MV_SERVER_TIME = "MV-Server-Time" as const;

/** Integer `policy_version` the server resolved capabilities under. A client that does not recognise it disables everything. */
export const MV_POLICY_VERSION = "MV-Policy-Version" as const;

/** Correlation id echoed into `problem.correlationId` and every audit row. Never derived from user input. */
export const MV_REQUEST_ID = "MV-Request-Id" as const;

/** One UUID per user *intent*, reused unchanged across automatic retries (plan §9). */
export const IDEMPOTENCY_KEY = "Idempotency-Key" as const;

/** Optimistic concurrency: `If-Match: "<version_no>"`. Absent on a mutation ⇒ 428. */
export const IF_MATCH = "If-Match" as const;

/**
 * Step-up proof.
 *  - tier 1: an opaque handle to a server-side elevated session (5 min, hard expiry, budgeted).
 *  - tier 2: a single-use token bound to action + resource + request fingerprint (120 s).
 * The value is a server-issued opaque handle; the client never holds an "I am elevated" flag.
 */
export const MV_STEP_UP = "MV-Step-Up" as const;

/** Entity tag used with `If-Match`. Weak validators are not accepted. */
export const ETAG = "ETag" as const;

/** DPoP proof (RFC 9449), signed by the device's non-extractable P-256 key. Required on key-envelope and secret endpoints. */
export const DPOP = "DPoP" as const;

/** Every response header the API sets on every response. */
export const RESPONSE_HEADERS = [
  MV_ACCESS_GENERATION,
  MV_SERVER_TIME,
  MV_POLICY_VERSION,
  MV_REQUEST_ID,
] as const;

/** Request headers the API reads. */
export const REQUEST_HEADERS = [IDEMPOTENCY_KEY, IF_MATCH, MV_STEP_UP, MV_REQUEST_ID, DPOP] as const;

/**
 * Headers that must never be written to a log line, an audit payload or a
 * test artefact. `DPoP` and `MV-Step-Up` carry proof material; `Authorization`
 * and `Cookie` carry session material.
 */
export const REDACTED_HEADERS = [
  "authorization",
  "cookie",
  "set-cookie",
  DPOP.toLowerCase(),
  MV_STEP_UP.toLowerCase(),
] as const;

export const HEADERS = {
  MV_ACCESS_GENERATION,
  MV_SERVER_TIME,
  MV_POLICY_VERSION,
  MV_REQUEST_ID,
  IDEMPOTENCY_KEY,
  IF_MATCH,
  MV_STEP_UP,
  ETAG,
  DPOP,
} as const;
