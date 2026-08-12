/**
 * `@mv/db` — schema, migrations, RLS policies and conformance fixtures.
 *
 * The only thing this package exports at runtime is the typed schema and the
 * organisation-context helper. It deliberately does not export a configured
 * client: connection ownership belongs to `apps/api`, which is also where the
 * request-scoped `SET LOCAL app.org_id` belongs.
 */
export * from "./schema.js";
export { bytea } from "./bytea.js";
export {
  ORG_CONTEXT_GUC,
  setOrgContext,
  clearOrgContextForTesting,
  NON_TENANT_TABLES,
  RLS_EXEMPT_TABLES,
  PARTITIONED_TENANT_TABLES,
} from "./org-context.js";
export { CLASSIFICATION_MANIFEST } from "./classification.js";
