import pg from "pg";
import { expect, test } from "vitest";

const databaseUrl = process.env.QUALITY_DATABASE_URL;

test.skipIf(!databaseUrl)("PostgreSQL migrations preserve the legacy public catalog", async () => {
  const connection = new pg.Client({ connectionString: databaseUrl });
  await connection.connect();
  try {
    const tables = await connection.query<{ name: string }>(`
      select table_name as name
      from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE'
    `);
    expect(tables.rows.map(({ name }) => name)).toEqual(expect.arrayContaining([
      "admins", "sessions", "audit_logs", "projects", "announcements",
      "releases", "artifacts", "media", "home_sections", "site_settings", "migration_records",
    ]));
    const publicRecords = await connection.query<{ id: string; status: string; version: string }>(`
      select id, status, content->>'version' as version
      from projects
      where deleted_at is null and coalesce(content->>'visibility', 'public') = 'public'
    `);
    expect(publicRecords.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "eventflow", status: "published", version: "V3.0.0" }),
      expect.objectContaining({ id: "online-rpg" }),
      expect.objectContaining({ id: "discord-music-bot" }),
      expect.objectContaining({ id: "field-dispatch-assistant" }),
      expect.objectContaining({ id: "multi-llm-router" }),
      expect.objectContaining({ id: "tw-stock-dashboard" }),
      expect.objectContaining({ id: "unity-idle-rpg" }),
      expect.objectContaining({ id: "discord-auto-bot" }),
      expect.objectContaining({ id: "auto-quest-translate-translations" }),
      expect.objectContaining({ id: "kuhub" }),
    ]));
  } finally {
    await connection.end();
  }
});
