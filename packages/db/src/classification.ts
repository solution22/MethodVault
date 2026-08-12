/**
 * Re-export of the classification manifest.
 *
 * The manifest itself lives in `@mv/contracts/classification`, because the API
 * and the leak scanner need it and neither may depend on `@mv/db`.
 *
 * This file exists at the path named in `.github/CODEOWNERS`
 * (`/packages/db/src/classification.ts  @security @backend @qa`) so that
 * touching classification from the database side still routes through the same
 * three reviewers. It intentionally contains no data of its own: two copies of
 * a classification is how a classification stops being true.
 */
export {
  CLASSIFICATION_MANIFEST,
  CLASSIFICATION_CLASSES,
  classificationSummary,
  columnsOf,
  encryptedColumns,
  manifestEntries,
  manifestTables,
} from "@mv/contracts/classification";

export type {
  ClassificationClass,
  ClassificationManifest,
  ColumnClassification,
  ManifestEntry,
} from "@mv/contracts/classification";
