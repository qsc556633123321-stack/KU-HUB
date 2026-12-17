import { eq } from "drizzle-orm";
import { loadEnvConfig } from "@next/env";
import { getDb } from "../src/platform/db";
import { artifacts, media } from "../src/platform/schema";
import { listStorageKeys, removeStoredFile } from "../src/platform/storage";

loadEnvConfig(process.cwd());

async function main() {
  const confirmed = process.argv.slice(2);
  if (confirmed.some((key) => !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/.test(key))) {
    throw new Error("Pass exact UUIDs from the dry-run report to remove them.");
  }
  const db = getDb();
  const before = new Date(Date.now() - 72 * 3_600_000);
  const selected = new Set(confirmed);
  let count = 0;
  for await (const key of listStorageKeys(before)) {
    if (selected.size && !selected.has(key)) continue;
    const [mediaUse, artifactsUse] = await Promise.all([
      db.select({ id: media.id }).from(media).where(eq(media.key, key)).limit(1),
      db.select({ id: artifacts.id }).from(artifacts).where(eq(artifacts.storageKey, key)).limit(1),
    ]);
    if (mediaUse.length || artifactsUse.length) continue;
    if (selected.size) await removeStoredFile(key);
    count++;
    console.log(key);
  }
  console.log(selected.size ? `Removed ${count} confirmed files.` : `Found ${count} unreferenced files older than 72 hours.`);
}

main().then(() => process.exit(0)).catch(() => {
  console.error("Storage cleanup failed. Verify the database and storage configuration.");
  process.exit(1);
});
