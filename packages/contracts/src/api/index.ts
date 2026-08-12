export * from "./common.js";
export * from "./items.js";
export * from "./vault-index.js";
export * from "./key-envelopes.js";

/**
 * Slice 1 ciphertext-bearing route table. Frozen paths, so the API, the SPA and
 * the leak-scanner proxy agree on what to assert against.
 */
export const CIPHERTEXT_ROUTES = Object.freeze({
  createVault: "POST /api/v1/vaults",
  listVaults: "GET /api/v1/vaults",
  vaultIndexBundle: "GET /api/v1/vaults/{vaultId}/index",
  createItem: "POST /api/v1/vaults/{vaultId}/items",
  readItem: "GET /api/v1/items/{itemId}",
  createVersion: "POST /api/v1/items/{itemId}/versions",
  readVersion: "GET /api/v1/items/{itemId}/versions/{versionId}",
  revealFields: "POST /api/v1/items/{itemId}/reveal",
  publishKeyEnvelopes: "POST /api/v1/key-envelopes",
  listKeyEnvelopes: "GET /api/v1/key-envelopes",
} as const);

/**
 * Endpoints that MUST reject a request lacking a valid, unrevoked DPoP proof
 * (plan §5.7). Without this a stolen cookie retrieves every wrapped key the
 * user can reach.
 */
export const DPOP_REQUIRED_ROUTES = Object.freeze([
  CIPHERTEXT_ROUTES.createVault,
  CIPHERTEXT_ROUTES.readItem,
  CIPHERTEXT_ROUTES.createItem,
  CIPHERTEXT_ROUTES.createVersion,
  CIPHERTEXT_ROUTES.readVersion,
  CIPHERTEXT_ROUTES.revealFields,
  CIPHERTEXT_ROUTES.publishKeyEnvelopes,
  CIPHERTEXT_ROUTES.listKeyEnvelopes,
  CIPHERTEXT_ROUTES.vaultIndexBundle,
] as const);

/** Endpoints that require a tier-1 elevated session or a tier-2 single-use token. */
export const STEP_UP_ROUTES = Object.freeze({
  tier1: [CIPHERTEXT_ROUTES.revealFields] as const,
  tier2: [] as const,
});
