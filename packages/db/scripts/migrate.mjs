#!/usr/bin/env node
/**
 * Migration runner.
 *
 * Applies `migrations/NNNN_*.sql` in filename order, one transaction per file,
 * recording the file's SHA-256 in `mv_migrations`. Re-running is a no-op;
 * re-running a file whose contents have CHANGED is a hard failure, because a
 * mutated migration means the schema in front of you is not the schema the
 * conformance gate signed off.
 *
 * Deliberately not `drizzle-kit`: the isolation mechanism is constraint
 * triggers, RLS policies, SECURITY DEFINER functions and composite foreign
 * keys that pin a referenced row's `kind`, none of which a schema differ emits
 * or round-trips safely.
 *
 * Usage:  DATABASE_URL=postgres://... node scripts/migrate.mjs [--dry-run]
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(HERE, "..", "migrations");

const dryRun = process.argv.includes("--dry-run");

function fail(message) {
  process.stderr.write(`migrate: ${message}\n`);
  process.exit(1);
}

async function migrationFiles() {
  const names = (await readdir(MIGRATIONS_DIR))
    .filter((n) => n.endsWith(".sql"))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return Promise.all(
    names.map(async (name) => {
      const sql = await readFile(join(MIGRATIONS_DIR, name), "utf8");
      return {
        version: name.slice(0, 4),
        name,
        sql,
        checksum: createHash("sha256").update(sql, "utf8").digest("hex"),
      };
    }),
  );
}

async function main() {
  const connectionString = process.env["DATABASE_URL"];
  if (!connectionString) fail("DATABASE_URL is not set");

  const files = await migrationFiles();
  if (files.length === 0) fail("no migrations found");

  if (dryRun) {
    for (const f of files) process.stdout.write(`${f.version}  ${f.name}  ${f.checksum}\n`);
    return;
  }

  const client = new pg.Client({ connectionString });
  await client.connect();

  try {
    // The migration log is created by 0001, so the first run has no table to
    // read. Treat a missing table as "nothing applied".
    let applied = new Map();
    const { rows: exists } = await client.query(
      "SELECT to_regclass('public.mv_migrations') IS NOT NULL AS present",
    );
    if (exists[0]?.present) {
      const { rows } = await client.query(
        "SELECT version, name, checksum FROM public.mv_migrations",
      );
      applied = new Map(rows.map((r) => [r.version, r]));
    }

    for (const file of files) {
      const prior = applied.get(file.version);
      if (prior) {
        if (prior.checksum !== file.checksum) {
          fail(
            `migration ${file.name} has already been applied but its contents have changed.\n` +
              `  applied checksum: ${prior.checksum}\n` +
              `  file checksum:    ${file.checksum}\n` +
              `  A mutated migration means the live schema is not the reviewed schema. ` +
              `Write a new migration instead.`,
          );
        }
        process.stdout.write(`= ${file.name} (already applied)\n`);
        continue;
      }

      process.stdout.write(`+ ${file.name}\n`);
      // Each file manages its own BEGIN/COMMIT so that a file needing
      // out-of-transaction DDL can say so explicitly.
      await client.query(file.sql);
      await client.query(
        `INSERT INTO public.mv_migrations (version, name, checksum, applied_at)
         VALUES ($1, $2, $3, $4)`,
        [file.version, file.name, file.checksum, new Date().toISOString()],
      );
    }

    process.stdout.write(`migrate: ${files.length} migration(s) reconciled\n`);
  } finally {
    await client.end();
  }
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
