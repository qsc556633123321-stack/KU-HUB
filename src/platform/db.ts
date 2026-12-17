import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

let pool: Pool | undefined;
let database: NodePgDatabase<typeof schema> | undefined;

export function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not configured.");
  if (!pool) {
    pool = new Pool({ connectionString, max: 5, connectionTimeoutMillis: 3_000, idleTimeoutMillis: 30_000 });
    pool.on("error", () => console.error("PostgreSQL idle connection error."));
  }
  return pool;
}

export function getDb(): NodePgDatabase<typeof schema> {
  return database ??= drizzle(getPool(), { schema });
}

export async function closeDb(): Promise<void> {
  const previousPool = pool;
  pool = undefined;
  database = undefined;
  await previousPool?.end();
}
