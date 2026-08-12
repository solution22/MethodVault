/**
 * Metadata classification vocabulary (plan §7).
 *
 * The rule a column must satisfy to be plaintext:
 *
 *   a field may be plaintext ONLY IF the server must evaluate it for tenancy,
 *   authorisation, ordering, concurrency or lifecycle, AND its value cannot
 *   identify a specific client system, account, person or credential.
 *
 * Both halves are required. "The server needs it" alone is not sufficient —
 * that argument is available for every column ever written, which is how
 * metadata encryption erodes.
 */
import { z } from "zod";

export const CLASSIFICATION_CLASSES = [
  /** The server evaluates it and it identifies nothing about a client. */
  "plaintext_operational",
  /** Class 1/2 envelope: names, usernames, URIs, labels, justifications. */
  "encrypted_searchable",
  /** Class 3/4 envelope: passwords, seeds, note bodies, all history values. */
  "encrypted_secret",
  /** Audit payloads, hashes, projections — derived from other data and redacted by construction. */
  "derived_redacted",
] as const;

export type ClassificationClass = (typeof CLASSIFICATION_CLASSES)[number];

export const ClassificationClassSchema = z.enum(CLASSIFICATION_CLASSES);

export interface ColumnClassification {
  readonly class: ClassificationClass;
  /**
   * Why this class, in one sentence. The rationale is not decoration: it is
   * what a reviewer checks a new column against, and what makes a wrong
   * classification visible rather than merely present.
   */
  readonly rationale: string;
}

/** `table.column` */
export type ColumnKey = `${string}.${string}`;

export type ClassificationManifest = Readonly<Record<ColumnKey, ColumnClassification>>;

export interface ManifestEntry {
  readonly table: string;
  readonly column: string;
  readonly class: ClassificationClass;
  readonly rationale: string;
}

/** Flatten the manifest into rows, for the conformance runner's temp table. */
export function manifestEntries(manifest: ClassificationManifest): ManifestEntry[] {
  return Object.entries(manifest).map(([key, value]) => {
    const dot = key.indexOf(".");
    return {
      table: key.slice(0, dot),
      column: key.slice(dot + 1),
      class: value.class,
      rationale: value.rationale,
    };
  });
}

export function manifestTables(manifest: ClassificationManifest): string[] {
  return [...new Set(manifestEntries(manifest).map((e) => e.table))].sort();
}

export function columnsOf(manifest: ClassificationManifest, table: string): ManifestEntry[] {
  return manifestEntries(manifest).filter((e) => e.table === table);
}
