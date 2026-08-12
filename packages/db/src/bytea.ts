import { customType } from "drizzle-orm/pg-core";

/**
 * `bytea` as a Node `Buffer`.
 *
 * Drizzle has no built-in bytea type. Ciphertext, wrapped keys, nonces,
 * signatures and hashes are all bytea and must never round-trip through a
 * JavaScript `string`: a string is immutable and GC-copied, so a value that
 * ever becomes one cannot be erased from memory (plan §4).
 */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});
