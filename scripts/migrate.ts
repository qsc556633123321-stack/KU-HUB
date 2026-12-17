import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { closeDb, getPool } from "../src/platform/db";

async function main() {
  const directory = resolve("migrations");
  const filenames = (await readdir(directory)).filter((name) => /^\d{4}-[\w-]+\.sql$/.test(name)).sort();
  if (filenames.length === 0) throw new Error("No SQL migrations found.");
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(153092843, 1)");
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      id text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    for (const id of filenames) {
      const source = (await readFile(resolve(directory, id), "utf8")).replace(/\r\n/g, "\n");
      const checksum = createHash("sha256").update(source).digest("hex");
      const previous = await client.query<{ checksum: string }>("SELECT checksum FROM schema_migrations WHERE id = $1", [id]);
      if (previous.rows.length) {
        if (previous.rows[0].checksum !== checksum) throw new Error(`Migration checksum mismatch: ${id}`);
        continue;
      }
      await client.query(source);
      await client.query("INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)", [id, checksum]);
      console.log(`Applied ${id}`);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

main().catch((error: unknown) => {
  const safeMessage = error instanceof Error && /^(Migration checksum mismatch: |No SQL migrations found\.|DATABASE_URL is not configured\.)/.test(error.message)
    ? error.message : "PostgreSQL migration failed.";
  console.error(safeMessage);
  process.exitCode = 1;
}).finally(closeDb);
