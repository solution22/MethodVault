/// <reference types="vite/client" />

/**
 * Build-time define from vite.config.ts. In a production build this folds to `false` and every
 * guarded block becomes dead code the bundler removes, so dev-only tripwires (the entropy guard,
 * the Secret invariant self-check, the query-cache scanner, the clock seam) are provably ABSENT
 * from the shipped artefact rather than merely inactive within it.
 */
declare const __MV_DEV__: boolean;
