import { and, asc, desc, eq, ilike, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { createCatalog, projectCategories, projectRecord, projectStatuses, type Project } from "@/core/catalog";
import { getDb } from "./db";
import { announcements, auditLogs, homeSections, media, projects, releases, siteSettings } from "./schema";

export class ContentError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const short = z.string().trim().max(190);
const long = z.string().trim().max(20000);
const idSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/);
const external = z.union([z.literal(""), z.url().refine((value) => {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password;
})]);
const productsInput = z.object({
  id: idSchema.optional(),
  name: short.min(1),
  description: long.default(""),
  longDescription: long.default(""),
  category: z.enum(projectCategories).default("Other"),
  domain: short.default(""),
  status: z.enum(projectStatuses).default("開發中"),
  version: short.default(""),
  technologies: z.array(short.min(1)).max(30).default([]),
  platforms: z.array(short.min(1)).max(15).default([]),
  installInstructions: long.default(""),
  systemRequirements: long.default(""),
  image: external.default(""),
  github: external.default(""),
  production: external.default(""),
  seoTitle: short.default(""),
  seoDescription: short.default(""),
  featured: z.boolean().default(false),
  labs: z.boolean().default(false),
  developmentStage: z.enum(["", "concept", "prototype", "alpha", "beta", "released", "production", "unconfirmed"]).default(""),
  sortOrder: z.number().int().min(0).max(9999).default(100),
  visibility: z.enum(["public","private"]).default("public"),
  mediaId: z.union([z.uuid(), z.literal("")]).optional(),
}).strict();

const announcementInput = z.object({
  title: short.min(1), summary: short.default(""), body: long.min(1), category: short.default("最新消息"),
  projectId: z.union([idSchema,z.literal("")]).optional(), pinned: z.boolean().default(false),
  publishedAt: z.union([z.iso.datetime({offset:true}), z.literal("")]).optional(),
}).strict();

const defaults = [
  ["hero", "探索 KUHUB"], ["quick", "快速入口"], ["featured", "精選產品"],
  ["updates", "最近更新"], ["games", "遊戲與娛樂"], ["tools", "工具與服務"],
  ["downloads", "下載中心"], ["assistant", "KU AI"], ["labs", "實驗室"], ["status", "服務狀態"],
] as const;
const homeInput = z.object({
  id: z.enum(["hero","quick","featured","updates","games","tools","downloads","assistant","labs","status"]),
  enabled: z.boolean().default(true), sortOrder: z.number().int().min(0).max(9999),
  title: short.optional(), description: short.optional(),
  href: z.string().regex(/^\/[a-z][a-z0-9/-]*$/).optional(),
  productIds: z.array(idSchema).max(20).optional(),
}).strict();

const settingsInput = z.object({
  id: z.literal("site").default("site"), name: short.min(1).default("KUHUB"), description: short.default(""),
  contactUrl: external.default(""), brandMediaId: z.union([z.uuid(),z.literal("")]).optional(),
  maintenance: z.boolean().default(false), betaEnabled: z.boolean().default(false),
}).strict();

export async function getSiteSettings() {
  const [row] = await getDb().select().from(siteSettings).where(eq(siteSettings.key,"site"));
  return settingsInput.parse(row?.value || {});
}

export async function getHomepage() {
  const db = getDb();
  const [rows, settings] = await Promise.all([db.select().from(homeSections), getSiteSettings()]);
  const sections = defaults.map(([id, title], index) => {
    const row = rows.find((item) => item.id === id);
    return { ...homeInput.parse({ id, title, sortOrder: index * 10, ...(row?.content || {}), ...(row && { id, sortOrder: row.sortOrder, enabled: row.enabled }) }) };
  }).sort((a,b) => a.sortOrder - b.sortOrder);
  return { sections, settings };
}

function state(action: string, current = "draft") {
  if (action === "publish") return "published" as const;
  if (action === "archive") return "archived" as const;
  if (["unpublish","draft","restore"].includes(action)) return "draft" as const;
  if (current === "published" || current === "archived") return current;
  return "draft" as const;
}

type Resource = "products" | "announcements" | "homepage" | "settings";
type Row = Record<string, unknown>;

export async function adminList(resource: string, query = "", page = 1): Promise<{ items: Row[]; total: number; page: number; pageSize: number }> {
  const db = getDb();
  const needle = query.trim().slice(0, 120).replace(/[\\%_]/g, "\\$&");
  const limit = 20;
  const cleanPage = Number.isSafeInteger(page) ? Math.min(1000, Math.max(1, page)) : 1;
  let items: Row[] = [];
  let total = 0;
  if (resource === "products") {
    const condition = needle ? or(ilike(projects.id,`%${needle}%`), ilike(sql<string>`${projects.content}->>'name'`,`%${needle}%`)) : undefined;
    const [rows, count] = await Promise.all([
      db.select().from(projects).where(condition).orderBy(desc(projects.updatedAt), projects.id).limit(limit).offset((cleanPage - 1) * limit),
      db.$count(projects, condition),
    ]);
    items = rows.map((row) => ({ ...row.content, ...row, state:row.status, publicationStatus: row.status, status: row.content.status, mediaId: row.coverMediaId, production: (row.content.links as {production?:string} | undefined)?.production }));
    total = count;
  } else if (resource === "announcements") {
    const condition = needle ? ilike(announcements.title,`%${needle}%`) : undefined;
    const [rows, count] = await Promise.all([
      db.select().from(announcements).where(condition).orderBy(desc(announcements.updatedAt)).limit(limit).offset((cleanPage - 1) * limit),
      db.$count(announcements, condition),
    ]);
    items = rows.map((row) => ({...row, publicationStatus: row.status, publishedAt: row.publishedAt?.toISOString() || ""}));
    total = count;
  } else if (resource === "homepage" || resource === "settings") {
    const home = await getHomepage();
    items = resource === "homepage" ? home.sections : [home.settings];
    total = items.length;
  }
  return { items, total, page: cleanPage, pageSize: limit };
}

export async function adminGet(resource: string, id: string): Promise<Row | undefined> {
  const db = getDb();
  if (resource === "products") {
    const [row] = await db.select().from(projects).where(eq(projects.id,id));
    return row && { ...row.content, ...row, state:row.status, publicationStatus: row.status, status: row.content.status, mediaId: row.coverMediaId, production: (row.content.links as {production?:string} | undefined)?.production };
  }
  if (resource === "announcements") {
    if (!idSchema.safeParse(id).success) return undefined;
    const [row] = await db.select().from(announcements).where(eq(announcements.id,id));
    return row && {...row, publicationStatus: row.status, publishedAt: row.publishedAt?.toISOString() || ""};
  }
  const result = await adminList(resource);
  return result.items.find((row) => row.id === id);
}

type Command = { resource: string; id?: string; action: string; data?: unknown; actorId: string; requestId: string; draftOnly?: boolean };

export async function mutateContent(command: Command): Promise<{id: string}> {
  const resource = z.enum(["products","announcements","homepage","settings"]).parse(command.resource) as Resource;
  const action = z.enum(["create","save","update","publish","unpublish","archive","trash","restore","draft","delete"]).parse(command.action);
  const now = new Date();
  return getDb().transaction(async (tx) => {
    let id = command.id || "";
    if (resource === "products") {
      const input = command.data === undefined ? undefined : productsInput.parse(command.data);
      id = idSchema.parse(id || input?.id);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"kuhub-product:" + id}, 0))`);
      const [previous] = await tx.select().from(projects).where(eq(projects.id,id)).for("update");
      if (!previous && !input) throw new ContentError(404,"找不到產品。");
      if (!command.id && previous) throw new ContentError(409,"公開 ID 已存在。");
      if (previous?.deletedAt && action !== "restore") throw new ContentError(409,"請先還原產品。");
      if (command.draftOnly && (previous && previous.status !== "draft" || !["create","save","update","draft"].includes(action))) throw new ContentError(403,"只能修改草稿。");
      const {sortOrder,visibility,mediaId,production,...fields} = input || {};
      if (mediaId) {
        const [cover] = await tx.select({id:media.id}).from(media).where(and(eq(media.id,mediaId),isNull(media.deletedAt))).for("share");
        if (!cover) throw new ContentError(400,"找不到可用封面。");
      }
      const oldContent = previous?.content || {};
      if (input?.id && input.id !== id) throw new ContentError(400,"公開 ID 無法重新指定。");
      const oldLinks = (oldContent.links || {}) as Record<string, unknown>;
      const content: Record<string,unknown> = { ...oldContent, ...fields, id, isProduct: true,
        ...(input && {sourceVisibility: input.github ? "public" : "unconfirmed", links: {...oldLinks, github: input.github, production: production || ""}}) };
      if (previous?.content.isProduct === undefined && !input) content.isProduct = previous?.content.isProduct ?? false;
      projectRecord.parse({...content,visibility:"public"});
      content.visibility = visibility ?? oldContent.visibility ?? "public";
      const next = state(action,previous?.status);
      const row = { id, content, status: next, sortOrder: sortOrder ?? previous?.sortOrder ?? 100,
        coverMediaId: mediaId === "" ? null : mediaId ?? previous?.coverMediaId,
        publishedAt: next === "published" ? previous?.publishedAt || now : null,
        deletedAt: ["trash","delete"].includes(action) ? now : null, updatedAt: now };
      if (previous) await tx.update(projects).set(row).where(eq(projects.id,id));
      else await tx.insert(projects).values(row);
    } else if (resource === "announcements") {
      const input = command.data === undefined ? undefined : announcementInput.parse(command.data);
      id = id ? idSchema.parse(id) : crypto.randomUUID();
      const [previous] = await tx.select().from(announcements).where(eq(announcements.id,id)).for("update");
      if (!previous && !input) throw new ContentError(404,"找不到公告。");
      if (previous?.deletedAt && action !== "restore") throw new ContentError(409,"請先還原公告。");
      if (command.draftOnly && (previous && previous.status !== "draft" || !["create","save","update","draft"].includes(action))) throw new ContentError(403,"只能修改草稿。");
      const next = state(action,previous?.status);
      const row = { id, title: input?.title ?? previous!.title, summary: input?.summary ?? previous?.summary ?? "",
        body: input?.body ?? previous!.body, category: input?.category ?? previous?.category ?? "最新消息", projectId: input ? input.projectId || null : previous?.projectId,
        pinned: input?.pinned ?? previous?.pinned ?? false, status: next, updatedAt: now,
        publishedAt: input?.publishedAt ? new Date(input.publishedAt) : next === "published" ? previous?.publishedAt || now : null,
        deletedAt: ["trash","delete"].includes(action) ? now : null };
      if (previous) await tx.update(announcements).set(row).where(eq(announcements.id,id));
      else await tx.insert(announcements).values(row);
    } else if (resource === "homepage") {
      if (command.draftOnly) throw new ContentError(403,"需具備發布權限。");
      const input = homeInput.parse({ ...(command.data as Record<string,unknown>), id: id || (command.data as {id?:string})?.id });
      id = input.id;
      const row = { id, content: input, enabled: input.enabled, sortOrder: input.sortOrder, updatedAt: now };
      await tx.insert(homeSections).values(row).onConflictDoUpdate({target:homeSections.id,set:row});
    } else {
      if (command.draftOnly) throw new ContentError(403,"需具備發布權限。");
      const input = settingsInput.parse(command.data);
      id = input.id;
      const row = {key:id,value:input,updatedAt:now};
      await tx.insert(siteSettings).values(row).onConflictDoUpdate({target:siteSettings.key,set:row});
    }
    await tx.insert(auditLogs).values({actorId:command.actorId,action,targetType:resource,targetId:id,
      summary:`${resource} ${action}`,outcome:"success",requestId:command.requestId});
    return {id};
  });
}

export async function getPublicCatalog() {
  const db = getDb();
  const [rows, notices] = await Promise.all([
    db.select({ id:projects.id, content:projects.content, coverMediaId:media.id }).from(projects)
      .leftJoin(media,and(eq(projects.coverMediaId,media.id),isNull(media.deletedAt)))
      .where(and(eq(projects.status,"published"),isNull(projects.deletedAt),sql`coalesce(${projects.content}->>'visibility','public') = 'public'`))
      .orderBy(asc(projects.sortOrder),asc(projects.id)),
    db.select().from(announcements).where(and(eq(announcements.status,"published"),isNull(announcements.deletedAt),lte(announcements.publishedAt,new Date())))
      .orderBy(desc(announcements.pinned),desc(announcements.publishedAt)).limit(100),
  ]);
  const entries: Project[] = rows.map((row) => {
    const entry = projectRecord.parse(row.content);
    return row.coverMediaId ? {...entry, image:`/api/files/${row.coverMediaId}`} : entry;
  });
  const catalog = createCatalog({list:()=>entries},[]);
  const recent = notices.map((notice) => ({
    kind:"announcement" as const, projectId:notice.projectId && catalog.getProject(notice.projectId) ? notice.projectId : "",
    projectName:notice.title, date:notice.publishedAt!.toISOString().slice(0,10), version:"", description:notice.body,
  }));
  const publishedVersions = await db.select().from(releases).where(and(eq(releases.status,"published"),eq(releases.channel,"stable"),isNull(releases.deletedAt),lte(releases.publishedAt,new Date()))).orderBy(desc(releases.publishedAt)).limit(100);
  const versionUpdates = publishedVersions.flatMap((release) => {
    const project = catalog.getProject(release.projectId);
    return project && release.publishedAt ? [{kind:"release" as const,projectId:project.id,projectName:project.name,date:release.publishedAt.toISOString().slice(0,10),version:release.version,description:release.releaseNotes}] : [];
  });
  return { ...catalog, getUpdates:()=> [...recent,...versionUpdates,...catalog.getUpdates()].sort((a,b)=>b.date.localeCompare(a.date)), announcements:recent };
}
