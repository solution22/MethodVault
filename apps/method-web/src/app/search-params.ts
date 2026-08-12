/**
 * Validated search params — THE "NO SECRETS IN URLS" CHOKEPOINT.
 *
 * Plan §3 chose TanStack Router specifically for this: "Typed, validated search params make 'no
 * secrets in URLs' enforceable rather than aspirational."
 *
 * Every route that reads the query string declares `validateSearch: safeSearch(schema)`. That
 * single wrapper does three things in a fixed order, and it is the only place they happen:
 *
 *   1. PARSE against a closed Zod schema. Unknown keys are stripped, not passed through. A
 *      `?token=…` appended by anyone gets dropped before any component can read it.
 *   2. ASSERT no parsed value looks like key material (dev only), so a legitimately-typed field
 *      that happens to be carrying a secret is caught.
 *   3. FAIL CLOSED. A parse failure yields the schema's defaults rather than throwing the user
 *      onto an error page — a bad query string is a navigation problem, not a crash — but the
 *      malformed values are discarded, never coerced.
 *
 * An ESLint rule in eslint.config.js requires `validateSearch` to be a call expression, so a
 * route cannot quietly hand-roll a validator that skips step 2.
 *
 * WHAT MAY GO IN A URL: UUIDs, enum values, page numbers, sort keys, booleans.
 * WHAT MAY NOT: a search query (it is a fragment of an encrypted credential name), any decrypted
 * value, any token, any envelope, any wrapped key. Plan §9 is explicit that ids belong in the URL
 * and envelopes do not.
 */
import { z } from 'zod';
import { assertNoSecretLikeDeep } from '@/security/entropy-guard';

/** Wrap every route schema in this. */
export function safeSearch<T extends z.ZodType>(schema: T, routeId: string): (input: Record<string, unknown>) => z.infer<T> {
  return (input: Record<string, unknown>) => {
    const parsed = schema.safeParse(input);
    // Fail closed to the schema's own defaults. `schema.parse({})` succeeds when every field is
    // optional-with-default, which is a requirement we enforce by using only such schemas here.
    const value: z.infer<T> = parsed.success ? parsed.data : (schema.parse({}) as z.infer<T>);
    assertNoSecretLikeDeep(value, `search params on route ${routeId}`);
    return value;
  };
}

const uuid = z.string().uuid();

/* ---------------------------------------------------------------------------------------------
 * Route schemas.
 * ------------------------------------------------------------------------------------------ */

/**
 * /vaults
 *
 * NOTE ON PAGINATION (docs/12 §5.7): the mockup's "Showing 6 of 22 vaults" with numbered pages
 * cannot be server-side name-ordered, because names are ciphertext. Keyset pagination on
 * `updated_at` is fine; NAME SORT IS CLIENT-SIDE AFTER DECRYPT. Hence `cursor` (an opaque
 * updated_at keyset cursor) rather than `page`, and `sort` restricted to fields the server can
 * actually order by — with 'name' handled entirely in the client.
 */
export const vaultsSearchSchema = z.object({
  kind: z.enum(['all', 'internal', 'client']).default('all'),
  sort: z.enum(['recent', 'name']).default('recent'),
  /** Opaque keyset cursor over `updated_at`. A timestamp, not a token. */
  cursor: z.string().max(40).optional(),
});
export type VaultsSearch = z.infer<typeof vaultsSearchSchema>;

/**
 * /vaults/$vaultId
 *
 * The selected item is a search param rather than a nested route because the mockup's detail
 * panel is a DRAWER over a live list, not a page. Putting it in the URL makes it linkable and
 * back-button-correct; it is a UUID, so it discloses nothing (see entropy-guard's allowlist).
 */
export const vaultDetailSearchSchema = z.object({
  item: uuid.optional(),
  type: z.enum(['all', 'login', 'api_key', 'secure_note', 'licence', 'server']).default('all'),
  sort: z.enum(['recent', 'name']).default('recent'),
});
export type VaultDetailSearch = z.infer<typeof vaultDetailSearchSchema>;

/** /vaults/$vaultId/items/new — the 4-step wizard. The step is in the URL; nothing else is. */
export const newItemSearchSchema = z.object({
  step: z.coerce.number().int().min(1).max(4).default(1),
});
export type NewItemSearch = z.infer<typeof newItemSearchSchema>;

/** /activity */
export const activitySearchSchema = z.object({
  outcome: z.enum(['all', 'success', 'denied', 'failed']).default('all'),
  cursor: z.string().max(40).optional(),
});
export type ActivitySearch = z.infer<typeof activitySearchSchema>;

/**
 * /locked and /auth/sign-in.
 *
 * `redirect` is a return path. It is validated as a SAME-ORIGIN ABSOLUTE PATH and nothing else —
 * no scheme, no host, no protocol-relative `//evil.example`, no backslash variant. An
 * unvalidated redirect param on a sign-in page is one of the oldest ways to phish a credential,
 * and this product's sign-in page is the highest-value phishing target it has.
 */
const safeReturnPath = z
  .string()
  .max(512)
  .refine(
    (value) =>
      value.startsWith('/') &&
      !value.startsWith('//') &&
      !value.startsWith('/\\') &&
      !value.includes('\\') &&
      !/^\/[a-z][a-z0-9+.-]*:/i.test(value),
    { message: 'redirect must be a same-origin absolute path' },
  );

export const authSearchSchema = z.object({
  redirect: safeReturnPath.optional(),
});
export type AuthSearch = z.infer<typeof authSearchSchema>;
