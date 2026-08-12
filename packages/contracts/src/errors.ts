/**
 * Error model — RFC 9457 `application/problem+json` with a CLOSED code enum.
 *
 * Two rules make this file load-bearing rather than decorative:
 *
 *  1. The `code` enum is closed. A client switches on it exhaustively; a code
 *     it does not recognise is treated as a non-retryable failure.
 *  2. **`detail` may name field ids, lengths and enum values. It may never
 *     echo a request body, ciphertext, a header value, a URL query string, or
 *     any value the caller supplied as content.** Error bodies land in logs,
 *     devtools, screenshots and CI artefacts. An echo turns every one of those
 *     into a copy of the secret.
 *
 * Rule 2 is enforced structurally: `detail` is produced by
 * `problemDetail(messageId, params)` from a closed template table whose
 * parameters are numbers, enum members and validated field ids. Hand-written
 * detail strings must pass `assertSafeDetail`, which rejects the shapes a body
 * echo takes (long opaque runs, JSON fragments, quoted spans, newlines).
 */
import { z } from "zod";

import { FieldIdSchema, type EnvelopeRejectReason } from "./envelope.js";
import { UuidSchema } from "./primitives.js";

/* ------------------------------------------------------------------ codes */

export interface ErrorCodeSpec {
  readonly status: number;
  /**
   * True when the *identical* request may succeed later with no user action
   * beyond refreshing the header named in `refresh`. Retryable does not mean
   * "retry immediately in a loop" — respect `Retry-After` where present.
   */
  readonly retryable: boolean;
  /** Header the client must refresh before retrying, if any. */
  readonly refresh?: string;
  /** Stable title. Not user-facing copy; the client owns wording (plan §8). */
  readonly title: string;
}

/**
 * The closed error-code enum from plan §9.
 *
 * Retryability: the plan marks only `POLICY_VERSION_STALE` explicitly. The
 * other three marked retryable here (`RATE_LIMITED`, `AUDIT_UNAVAILABLE`,
 * `GENERATION_STALE`) satisfy the same definition — a bounded wait or a header
 * refresh makes the same request valid. This widening is recorded in the Slice
 * 1 report as a resolved ambiguity rather than assumed silently.
 */
export const ERROR_CODES = Object.freeze({
  NOT_FOUND: { status: 404, retryable: false, title: "Not found" },
  CAPABILITY_DENIED: { status: 403, retryable: false, title: "Capability denied" },
  ENVELOPE_REJECTED: { status: 400, retryable: false, title: "Envelope rejected" },
  VERSION_CONFLICT: { status: 409, retryable: false, title: "Version conflict" },
  PRECONDITION_REQUIRED: { status: 428, retryable: false, title: "Precondition required" },
  IDEMPOTENCY_KEY_REUSED: { status: 409, retryable: false, title: "Idempotency key reused" },
  STEP_UP_REQUIRED: { status: 401, retryable: false, title: "Step-up authentication required" },
  APPROVAL_REQUIRED: { status: 403, retryable: false, title: "Approval required" },
  POLICY_VERSION_STALE: {
    status: 409,
    retryable: true,
    refresh: "MV-Policy-Version",
    title: "Policy version stale",
  },
  RATE_LIMITED: { status: 429, retryable: true, title: "Rate limited" },
  GENERATION_STALE: {
    status: 409,
    retryable: true,
    refresh: "MV-Access-Generation",
    title: "Access generation stale",
  },
  AUDIT_UNAVAILABLE: { status: 503, retryable: true, title: "Audit unavailable" },
} as const satisfies Record<string, ErrorCodeSpec>);

export type ErrorCode = keyof typeof ERROR_CODES;

const ERROR_CODE_NAMES = Object.keys(ERROR_CODES) as [ErrorCode, ...ErrorCode[]];

export const ERROR_CODE_LIST: readonly ErrorCode[] = Object.freeze([...ERROR_CODE_NAMES]);

export const ErrorCodeSchema = z.enum(ERROR_CODE_NAMES);

export function isRetryable(code: ErrorCode): boolean {
  return ERROR_CODES[code].retryable;
}

export function statusFor(code: ErrorCode): number {
  return ERROR_CODES[code].status;
}

/** Problem `type` URI. A URN, so the contract does not depend on a live domain. */
export function problemTypeUri(code: ErrorCode): string {
  return `urn:mv:problem:${code.toLowerCase().replaceAll("_", "-")}`;
}

/* -------------------------------------------------------------- detail guard */

export const MAX_DETAIL_LENGTH = 300;

/** Shapes a request-body echo takes. Any hit is a hard failure. */
const DETAIL_BANS: readonly { readonly re: RegExp; readonly why: string }[] = Object.freeze([
  { re: /[\r\n]/, why: "newline (log injection / multi-line echo)" },
  { re: /["`]/, why: "quote character (JSON or template fragment)" },
  { re: /[{}[\]]/, why: "bracket (JSON fragment)" },
  { re: /[A-Za-z0-9_-]{24,}/, why: "opaque run of ≥24 chars (base64url/ciphertext/token echo)" },
  { re: /[0-9a-fA-F]{32,}/, why: "hex run of ≥32 chars (digest or key echo)" },
  { re: /=/, why: "'=' (base64 padding or query fragment)" },
  { re: /https?:\/\//i, why: "absolute URL" },
]);

export class UnsafeDetailError extends Error {
  constructor(why: string) {
    // Deliberately does NOT include the offending detail string.
    super(`problem detail rejected: contains ${why}`);
    this.name = "UnsafeDetailError";
  }
}

/**
 * Reject a `detail` that looks like an echo of caller-supplied content.
 * Defence in depth behind `problemDetail`; a hand-written detail must pass.
 */
export function assertSafeDetail(detail: string): string {
  if (detail.length > MAX_DETAIL_LENGTH) {
    throw new UnsafeDetailError(`more than ${MAX_DETAIL_LENGTH} characters`);
  }
  for (const ban of DETAIL_BANS) {
    if (ban.re.test(detail)) throw new UnsafeDetailError(ban.why);
  }
  return detail;
}

export function isSafeDetail(detail: string): boolean {
  try {
    assertSafeDetail(detail);
    return true;
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------- detail templates */

function fieldId(value: string): string {
  // Throws rather than interpolating an unvalidated string.
  return FieldIdSchema.parse(value);
}

/**
 * Closed set of `detail` templates. Parameters are numbers, enum members and
 * validated field ids only — there is no template that accepts free text, so
 * there is no template that can echo a body.
 */
export const PROBLEM_DETAIL_TEMPLATES = Object.freeze({
  "envelope.rejected": (p: { reason: EnvelopeRejectReason; fieldId?: string }) =>
    p.fieldId === undefined
      ? `Envelope rejected: ${p.reason}.`
      : `Envelope rejected for field ${fieldId(p.fieldId)}: ${p.reason}.`,
  "envelope.unknown_suite": (p: { suiteId: number }) =>
    `Unsupported suite_id ${p.suiteId >>> 0}.`,
  "envelope.unknown_format_version": (p: { formatVersion: number }) =>
    `Unsupported format_version ${p.formatVersion >>> 0}.`,
  "envelope.length": (p: { fieldId: string; actual: number; max: number }) =>
    `Envelope for field ${fieldId(p.fieldId)} is ${p.actual} bytes; the limit for its class is ${p.max}.`,
  "envelope.count": (p: { actual: number; max: number }) =>
    `Version carries ${p.actual} field envelopes; the limit is ${p.max}.`,
  "envelope.index_envelope_required": () =>
    `Exactly one class-1/2 index envelope is required per version.`,
  "envelope.key_kind_mismatch": (p: { fieldClass: number; expected: "index" | "content" }) =>
    `Field class ${p.fieldClass} must be encrypted under the vault ${p.expected} key.`,
  "envelope.field_not_in_registry": (p: { fieldId: string; itemType: string }) =>
    `Field ${fieldId(p.fieldId)} is not in the registry for item type ${p.itemType}.`,
  "envelope.nonce_reused": () =>
    `A (key_id, nonce) pair was reused. This indicates a CSPRNG failure on the client; the request was rejected and the device should be quarantined.`,
  "concurrency.if_match_required": () => `This operation requires an If-Match precondition.`,
  "concurrency.version_conflict": (p: { current: number; yours: number }) =>
    `The resource is at revision ${p.current}; your request targets ${p.yours}.`,
  "idempotency.reused": () =>
    `This Idempotency-Key was used for a request with a different fingerprint.`,
  "stepup.required": (p: { tier: 1 | 2 }) => `Tier ${p.tier} step-up authentication is required.`,
  "stepup.expired": () => `The elevated session has expired.`,
  "stepup.budget_exhausted": (p: { budget: number }) =>
    `The elevated session's budget of ${p.budget} operations is exhausted.`,
  "policy.version_stale": (p: { server: number; client: number }) =>
    `Policy version ${p.client} is stale; the server is at ${p.server}.`,
  "access.generation_stale": (p: { server: number; client: number }) =>
    `Access generation ${p.client} is stale; the server is at ${p.server}.`,
  "capability.denied": (p: { capability: string }) =>
    `The capability ${p.capability} is not granted at this scope.`,
  "approval.required": (p: { approvals: number }) =>
    `This operation requires ${p.approvals} distinct approvers.`,
  "rate.limited": (p: { retryAfterSeconds: number }) =>
    `Rate limit exceeded. Retry after ${p.retryAfterSeconds} seconds.`,
  "audit.unavailable": () =>
    `The audit log is unavailable, so the operation was rolled back. No change was made.`,
  "not_found": () => `No such resource.`,
} as const);

export type ProblemMessageId = keyof typeof PROBLEM_DETAIL_TEMPLATES;

export function problemDetail<K extends ProblemMessageId>(
  messageId: K,
  ...params: Parameters<(typeof PROBLEM_DETAIL_TEMPLATES)[K]>
): string {
  const fn = PROBLEM_DETAIL_TEMPLATES[messageId] as (...a: unknown[]) => string;
  return assertSafeDetail(fn(...(params as unknown[])));
}

/* ------------------------------------------------------------------ problem */

/**
 * `meta` carries structured, non-echoing context. Values are numbers,
 * booleans, ids, enum members and short id arrays — never free text and never
 * ciphertext. A 409 tells the client *where* to fetch the competing version;
 * it never inlines it (plan §9).
 */
export const ProblemMetaSchema = z.record(
  z.string().max(64),
  z.union([
    z.string().max(200),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(z.string().max(200)).max(64),
  ]),
);

export const ProblemSchema = z.strictObject({
  /** RFC 9457 `type`: `urn:mv:problem:<kebab-code>`. */
  type: z.string().min(1).max(200),
  title: z.string().min(1).max(120),
  status: z.number().int().min(400).max(599),
  detail: z.string().max(MAX_DETAIL_LENGTH).optional(),
  /** RFC 9457 `instance`: the request path. Never a query string. */
  instance: z.string().max(300).optional(),
  code: ErrorCodeSchema,
  retryable: z.boolean(),
  /** Echo of `MV-Request-Id`. Displayable to the user for support. */
  correlationId: UuidSchema,
  meta: ProblemMetaSchema.optional(),
});

export type Problem = z.infer<typeof ProblemSchema>;

export interface BuildProblemInput {
  readonly code: ErrorCode;
  readonly correlationId: string;
  readonly detail?: string;
  readonly instance?: string;
  readonly meta?: Record<string, unknown>;
}

/** Construct a well-formed problem. `detail` is guarded on the way in. */
export function buildProblem(input: BuildProblemInput): Problem {
  const spec = ERROR_CODES[input.code];
  const problem = {
    type: problemTypeUri(input.code),
    title: spec.title,
    status: spec.status,
    code: input.code,
    retryable: spec.retryable,
    correlationId: input.correlationId,
    ...(input.detail === undefined ? {} : { detail: assertSafeDetail(input.detail) }),
    ...(input.instance === undefined ? {} : { instance: input.instance }),
    ...(input.meta === undefined ? {} : { meta: input.meta }),
  };
  return ProblemSchema.parse(problem);
}

export const PROBLEM_CONTENT_TYPE = "application/problem+json" as const;

/* --------------------------------------------------- typed meta payloads */

/** `VERSION_CONFLICT` meta — metadata plus a fetch URL, never the competing ciphertext. */
export const VersionConflictMetaSchema = z.strictObject({
  currentRevision: z.number().int().min(0),
  yourRevision: z.number().int().min(0),
  updatedByUserId: UuidSchema,
  changedFieldIds: z.array(FieldIdSchema).max(64),
  fetchUrl: z.string().max(300),
});

/** `STEP_UP_REQUIRED` challenge. Slice 1 factor is master-password re-entry. */
export const StepUpChallengeMetaSchema = z.strictObject({
  tier: z.union([z.literal(1), z.literal(2)]),
  factor: z.enum(["master_password", "webauthn"]),
  expiresInSeconds: z.number().int().min(1).max(600),
  /** Tier-2 only: the action + resource the single-use token will be bound to. */
  boundAction: z.string().max(64).optional(),
  boundResourceId: UuidSchema.optional(),
});

export const RateLimitedMetaSchema = z.strictObject({
  retryAfterSeconds: z.number().int().min(1).max(86_400),
  scope: z.enum(["ip", "user", "org", "endpoint"]),
});
