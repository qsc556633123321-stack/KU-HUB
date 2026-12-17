import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { JsonCatalogRepository } from "../src/core/catalog";
import { closeDb, getDb } from "../src/platform/db";
import { announcements, categories, migrationRecords, projects, projectTags, tags } from "../src/platform/schema";

const announcementSchema = z.object({
  projectId: z.string().min(1),
  date: z.iso.date(),
  version: z.string().min(1),
  description: z.string().min(1),
}).strict();
const keyFrom = (text: string) => createHash("sha256").update(text).digest("hex");

async function main() {
  const input = JSON.parse(await readFile("data/projects.json", "utf8")) as Record<string, unknown>[];
  const normalized = new JsonCatalogRepository(input).list();
  if (input.some((record) => {
    if (record.sourceVisibility !== "private" && record.sourceVisibility !== "unconfirmed") return false;
    const links = record.links as { github?: string } | undefined;
    return Boolean(record.github || links?.github);
  })) throw new Error("An unconfirmed source URL needs review.");
  const news = z.array(announcementSchema).parse(JSON.parse(await readFile("data/announcements.json", "utf8")));
  const projectIds = new Set(normalized.map(({ id }) => id));
  if (news.some(({ projectId }) => !projectIds.has(projectId))) throw new Error("Invalid announcement project reference.");

  const report = await getDb().transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(153092843, 2)`);
    const initial = {
      projects: await tx.$count(projects),
      announcements: await tx.$count(announcements),
    };
    const newProjects = [];
    const newAnnouncements = [];
    for (const [sortOrder, project] of normalized.entries()) {
      const categoryId = project.category.toLowerCase().replaceAll(" ", "-");
      await tx.insert(categories).values({ id: categoryId, name: project.category }).onConflictDoNothing();
      const [inserted] = await tx.insert(projects).values({
        id: project.id,
        categoryId,
        content: input[sortOrder],
        status: "published",
        publishedAt: project.lastUpdated ? new Date(project.lastUpdated + "T00:00:00Z") : null,
        sortOrder,
      }).onConflictDoNothing().returning({ id: projects.id });
      if (!inserted) continue;
      newProjects.push(inserted.id);
      for (const name of new Set(project.technologies)) {
        const tagId = keyFrom(name).slice(0, 32);
        await tx.insert(tags).values({ id: tagId, name }).onConflictDoNothing();
        await tx.insert(projectTags).values({ tagId, projectId: project.id }).onConflictDoNothing();
      }
    }

    for (const entry of news) {
      const id = "legacy-" + keyFrom(JSON.stringify([entry.projectId, entry.date, entry.version])).slice(0, 32);
      const [inserted] = await tx.insert(announcements).values({
        id,
        projectId: entry.projectId,
        title: entry.version,
        summary: entry.description,
        body: entry.description,
        category: "release",
        status: "published",
        publishedAt: new Date(entry.date + "T00:00:00Z"),
      }).onConflictDoNothing().returning({ id: announcements.id });
      if (inserted) newAnnouncements.push(inserted.id);
    }

    const checksum = keyFrom(JSON.stringify([input, news]));
    await tx.insert(migrationRecords).values({ id: "catalog-" + checksum, checksum }).onConflictDoNothing();
    return { before: initial, inserted: { projects: newProjects, announcements: newAnnouncements },
      unchanged: { projects: normalized.length - newProjects.length, announcements: news.length - newAnnouncements.length },
      after: { projects: initial.projects + newProjects.length, announcements: initial.announcements + newAnnouncements.length } };
  });
  console.log(JSON.stringify(report, null, 2));
}

main().catch(() => {
  console.error("Catalog import failed. Check the PostgreSQL connection, migrations and approved source data.");
  process.exitCode = 1;
}).finally(closeDb);
