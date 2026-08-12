export * from "./types.js";
export { CLASSIFICATION_MANIFEST } from "./manifest.js";

import { CLASSIFICATION_MANIFEST } from "./manifest.js";
import { manifestEntries, type ClassificationClass } from "./types.js";

/** Count of entries per class — a quick sanity figure for a review or a report. */
export function classificationSummary(): Record<ClassificationClass, number> {
  const out = {
    plaintext_operational: 0,
    encrypted_searchable: 0,
    encrypted_secret: 0,
    derived_redacted: 0,
  };
  for (const e of manifestEntries(CLASSIFICATION_MANIFEST)) out[e.class] += 1;
  return out;
}

/**
 * Columns whose contents are ciphertext the server cannot read. Used by the
 * leak scanner and by the log redactor: a value from one of these columns
 * appearing anywhere in plaintext is a finding, not a formatting choice.
 */
export function encryptedColumns(): string[] {
  return manifestEntries(CLASSIFICATION_MANIFEST)
    .filter((e) => e.class === "encrypted_searchable" || e.class === "encrypted_secret")
    .map((e) => `${e.table}.${e.column}`)
    .sort();
}
