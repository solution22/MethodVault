/**
 * `@mv/contracts` — the frozen boundary between the API, the two SPAs and the
 * database.
 *
 * This package is owned three ways (@backend @frontend @security) and is the
 * only real collision point in the repository. Treat it as frozen: complete,
 * minimal and stable. Change it only in pull requests that touch nothing else.
 */
export * from "./primitives.js";
export * from "./enums.js";
export * from "./capabilities.js";
export * from "./presets.js";
export * from "./envelope.js";
export * from "./errors.js";
export * from "./headers.js";
export * from "./classification/index.js";
export * from "./api/index.js";

/**
 * Contract version. Bumped when any wire shape changes; the API refuses a
 * client that reports an incompatible major.
 */
export const CONTRACT_VERSION = "1.0.0" as const;
