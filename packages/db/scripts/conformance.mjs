#!/usr/bin/env node
/**
 * Schema conformance runner — `npm run conformance`.
 *
 * Runs every check in `conformance/*.sql` against a live database and fails on
 * the first violation row. Each check returns
 * `(check_name, object_name, detail)`; zero rows is a pass.
 *
 * These are not style rules. Each one closes a bug class that a code review
 * cannot reliably catch:
 *
 *   01 tenant `org_id NOT NULL`      — a table without it has no boundary
 *   02 `UNIQUE (id, org_id)`         — without it, composite FKs are impossible
 *   03 RLS enabled AND forced        — the tripwire, failing closed
 *   04 no single-column FK to tenant — the cross-org pointer bug class
 *   05 no FK crosses an org boundary — except `users` / `organisation_memberships`
 *   06 no clock defaults             — a default bypasses the injectable Clock
 *   07 classification, both ways     — the manifest cannot decay
 *   08 mv_app cannot write audit     — and cannot SET ROLE to the writer
 *   09 definer functions pinned      — search_path and ownership
 *   10 recovery trigger is deferred  — the recovery-envelope invariant
 *   11 audit allowlist parity        — database vs @mv/contracts
 *   12 policy version parity         — registry vs frozen code constants
 *   13 Drizzle matches the database  — the typed surface cannot drift silently
 *
 * Usage:  DATABASE_URL=postgres://... node scripts/conformance.mjs
 *
 * Requires `@mv/contracts` to be built first: the manifest and the allowlists
 * are read from its compiled output, not re-typed here.
 */
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";

import { CLASSIFICATION_MANIFEST, manifestEntries } from "@mv/contracts/classification";
import {
  AUDIT_ACTIONS,
  AUDIT_PAYLOAD_KEY_ALLOWLIST,
  AUDIT_TARGET_KINDS,
} from "@mv/contracts";
import {
  POLICY_DIGEST_SHA256,
  POLICY_VERSION,
  POLICY_VERSION_LABEL,
  CAPABILITY_COUNT,
  RESERVED_CAPABILITY_MASK,
} from "@mv/contracts";
import { ALL_TABLES } from "../dist/schema.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const CHECKS_DIR = join(HERE, "..", "conformance");

function fail(message) {
  process.stderr.write(`conformance: ${message}\n`);
  process.exit(1);
}

/**
 * Load the fixtures the SQL checks join against, as TEMP tables. Temp tables
 * rather than parameters because a check should read as SQL a reviewer can run
 * by hand.
 */
async function loadFixtures(client) {
  await client.query(`
    CREATE TEMP TABLE mv_manifest (
      table_name text NOT NULL,
      column_name text NOT NULL,
      class text NOT NULL,
      rationale text NOT NULL
    ) ON COMMIT PRESERVE ROWS;

    CREATE TEMP TABLE mv_expected_allowlist (
      kind text NOT NULL,
      value text NOT NULL
    ) ON COMMIT PRESERVE ROWS;

    CREATE TEMP TABLE mv_expected_policy (
      version integer NOT NULL,
      label text NOT NULL,
      checksum text NOT NULL,
      capability_count smallint NOT NULL,
      reserved_bitmask bigint NOT NULL
    ) ON COMMIT PRESERVE ROWS;
  `);

  const entries = manifestEntries(CLASSIFICATION_MANIFEST);
  if (entries.length === 0) fail("the classification manifest is empty");

  for (const e of entries) {
    await client.query(
      "INSERT INTO mv_manifest (table_name, column_name, class, rationale) VALUES ($1,$2,$3,$4)",
      [e.table, e.column, e.class, e.rationale],
    );
  }

  const allowlist = [
    ...AUDIT_PAYLOAD_KEY_ALLOWLIST.map((v) => ["payload_key", v]),
    ...AUDIT_ACTIONS.map((v) => ["action", v]),
    ...AUDIT_TARGET_KINDS.map((v) => ["target_kind", v]),
  ];
  for (const [kind, value] of allowlist) {
    await client.query("INSERT INTO mv_expected_allowlist (kind, value) VALUES ($1,$2)", [
      kind,
      value,
    ]);
  }

  await client.query(
    `INSERT INTO mv_expected_policy (version, label, checksum, capability_count, reserved_bitmask)
     VALUES ($1,$2,$3,$4,$5)`,
    [
      POLICY_VERSION,
      POLICY_VERSION_LABEL,
      POLICY_DIGEST_SHA256,
      CAPABILITY_COUNT,
      RESERVED_CAPABILITY_MASK,
    ],
  );
}

/**
 * Check 13 — the Drizzle schema and the database agree, both ways.
 *
 * Drizzle is hand-written against hand-written SQL, so nothing but this
 * compares them. A column that exists in one and not the other produces
 * queries that fail at runtime, in production, on the request that needed it.
 */
async function checkDrizzleParity(client) {
  const { rows } = await client.query(`
    SELECT c.relname AS table_name, a.attname AS column_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND c.relispartition = false
  `);

  const dbColumns = new Set(rows.map((r) => `${r.table_name}.${r.column_name}`));
  const drizzleColumns = new Set();

  for (const [tableName, table] of Object.entries(ALL_TABLES)) {
    for (const column of Object.values(table)) {
      const name = column?.name;
      if (typeof name === "string") drizzleColumns.add(`${tableName}.${name}`);
    }
  }

  const violations = [];
  for (const key of dbColumns) {
    if (!drizzleColumns.has(key)) {
      violations.push({
        check_name: "13_drizzle_parity",
        object_name: key,
        detail: "column exists in the database but not in the Drizzle schema",
      });
    }
  }
  for (const key of drizzleColumns) {
    if (!dbColumns.has(key)) {
      violations.push({
        check_name: "13_drizzle_parity",
        object_name: key,
        detail: "column exists in the Drizzle schema but not in the database",
      });
    }
  }
  return violations;
}

async function main() {
  const connectionString = process.env["DATABASE_URL"];
  if (!connectionString) fail("DATABASE_URL is not set");

  const client = new pg.Client({ connectionString });
  await client.connect();

  const violations = [];
  try {
    await loadFixtures(client);

    const files = (await readdir(CHECKS_DIR))
      .filter((n) => n.endsWith(".sql"))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    for (const file of files) {
      const sql = await readFile(join(CHECKS_DIR, file), "utf8");
      const { rows } = await client.query(sql);
      violations.push(...rows);
      const mark = rows.length === 0 ? "ok  " : "FAIL";
      process.stdout.write(`${mark} ${file} (${rows.length})\n`);
    }

    const drizzle = await checkDrizzleParity(client);
    violations.push(...drizzle);
    process.stdout.write(
      `${drizzle.length === 0 ? "ok  " : "FAIL"} 13_drizzle_parity.js (${drizzle.length})\n`,
    );
  } finally {
    await client.end();
  }

  if (violations.length > 0) {
    process.stderr.write(`\nconformance: ${violations.length} violation(s)\n\n`);
    for (const v of violations) {
      process.stderr.write(`  [${v.check_name}] ${v.object_name}\n      ${v.detail}\n`);
    }
    process.stderr.write(
      "\nNone of these are style findings. Each one closes a cross-organisation or\n" +
        "metadata-leak bug class; see the header comment in the failing check.\n",
    );
    process.exit(1);
  }

  process.stdout.write("\nconformance: all checks passed\n");
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
