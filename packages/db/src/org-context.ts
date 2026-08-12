/**
 * Organisation context.
 *
 * Every request-scoped transaction must issue `SET LOCAL app.org_id` before it
 * touches a tenant table. If it does not, `mv_current_org()` RAISES — queries
 * error rather than returning nothing, and certainly rather than returning
 * everything. That distinction is the entire value of the tripwire: a silent
 * empty result set looks like "no data", which an application will happily
 * render, whereas an exception stops the request.
 *
 * RLS is NOT the encryption boundary and must never be described as one
 * (CLAUDE.md §65). A row this policy lets through is still ciphertext.
 */

export const ORG_CONTEXT_GUC = "app.org_id" as const;

/** Tables with no `org_id`. Mirrors `mv_non_tenant_tables()` in migration 0008. */
export const NON_TENANT_TABLES = Object.freeze([
  "organisations",
  "users",
  "policy_versions",
  "mv_migrations",
]);

/** Tables intentionally without RLS. Mirrors `mv_rls_exempt_tables()`. */
export const RLS_EXEMPT_TABLES = Object.freeze(["users", "policy_versions", "mv_migrations"]);

/** Tenant tables whose unique constraint must include the partition key. */
export const PARTITIONED_TENANT_TABLES = Object.freeze(["audit_events"]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface SqlExecutor {
  /** Executes a statement. Parameters are bound, never interpolated. */
  query(text: string, values?: readonly unknown[]): Promise<unknown>;
}

/**
 * Set the organisation for the CURRENT TRANSACTION.
 *
 * `SET LOCAL` is mandatory: a plain `SET` would leak the organisation to the
 * next request that reuses the pooled connection, which is a cross-client read
 * waiting for a busy afternoon.
 *
 * The uuid is validated before it reaches `set_config`, because `set_config`
 * takes a string and a malformed value would defer the failure to the first
 * query rather than the moment the mistake was made.
 */
export async function setOrgContext(tx: SqlExecutor, orgId: string): Promise<void> {
  if (!UUID_RE.test(orgId)) {
    throw new Error("setOrgContext: orgId must be a lowercase canonical UUID");
  }
  // `set_config(name, value, is_local => true)` is the parameterisable form of
  // SET LOCAL. SET LOCAL itself cannot take a bind parameter.
  await tx.query("SELECT set_config($1, $2, true)", [ORG_CONTEXT_GUC, orgId]);
}

/**
 * Clear the organisation context. FOR TESTS ONLY — it exists so the isolation
 * suite can assert that every tenant query errors with no context set (Slice 1
 * criterion 14). Production code has no reason to call it.
 */
export async function clearOrgContextForTesting(tx: SqlExecutor): Promise<void> {
  await tx.query("SELECT set_config($1, '', true)", [ORG_CONTEXT_GUC]);
}
