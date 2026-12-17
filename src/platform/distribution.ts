import sharp from 'sharp'
import {verifyApk} from './publisher'
import { and, desc, eq, isNull, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { compare, valid } from "semver";
import { getDb } from "./db";
import { artifacts, media, projects, releases, siteSettings } from "./schema";
import { openStoredFile, removeStoredFile, StorageValidationError, storeFile } from "./storage";

const versionSchema = z.string().max(80).refine((value) => valid(value) !== null);
const dimension = z.string().regex(/^[\da-z-]+$/).max(32).optional();
const releaseQuery = z.object({
  platform: dimension,
  architecture: dimension,
  channel: z.enum(["stable", "beta", "alpha", "internal","development"]).default("stable"),
  currentVersion: versionSchema.optional(),
});
const uuid = z.string().uuid();

async function channelAllowed(channel: string, authenticated: boolean) {
  if (channel === "stable" || authenticated) return true;
  if (channel !== "beta" && channel !== "alpha") return false;
  const enabledChannels = (process.env.KUHUB_PUBLIC_TEST_CHANNELS ?? "beta").split(",").map((value) => value.trim());
  if (!enabledChannels.includes(channel)) return false;
  const [setting] = await getDb().select().from(siteSettings).where(eq(siteSettings.key, "site")).limit(1);
  return z.object({ betaEnabled: z.literal(true) }).safeParse(setting?.value).success;
}

export function compareVersions(left: string, right: string) {
  return valid(left) && valid(right) ? compare(left, right) : null;
}

const publicProduct = () => and(
  eq(projects.status, "published"), isNull(projects.deletedAt), or(isNull(projects.publishedAt), lte(projects.publishedAt, new Date())),
  sql`coalesce(${projects.content}->>'visibility', 'public') = 'public'`,
);
const publishedRelease = (authorized=false) => and(authorized?undefined:sql`not exists(select 1 from access_releases rule where rule.release_id=${releases.id})`,sql`not exists(select 1 from ku_products product where product.id=${releases.projectId} and not product.enabled)`,eq(releases.status, "published"), isNull(releases.deletedAt), lte(releases.publishedAt, new Date()));

function safeHttps(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

const publicArtifact = {
  id: artifacts.id, platform: artifacts.platform, architecture: artifacts.architecture,
  fileName: artifacts.fileName, mimeType: artifacts.mimeType, size: artifacts.size, sha256: artifacts.sha256,
};

export async function listReleases(slug: string, search: URLSearchParams, allowInternal = false) {
  const keys = [...search.keys()];
  if (new Set(keys).size !== keys.length || keys.some((key)=>!["platform","architecture","channel","currentVersion"].includes(key))) throw new StorageValidationError("查詢參數無效。",400);
  const parsed = releaseQuery.safeParse(Object.fromEntries(search));
  if (!parsed.success) throw new StorageValidationError("查詢參數無效。",400);
  const query = parsed.data;
  if (!process.env.DATABASE_URL || !(await channelAllowed(query.channel, allowInternal))) return [];
  const rows = await getDb().select({
    release: releases, artifact: publicArtifact,
  }).from(releases)
    .innerJoin(projects, eq(projects.id, releases.projectId))
    .leftJoin(artifacts, and(eq(artifacts.releaseId, releases.id),
      query.platform ? eq(artifacts.platform, query.platform) : undefined,
      query.architecture ? eq(artifacts.architecture, query.architecture) : undefined))
    .where(and(eq(releases.projectId, slug === "ku-ai" ? "discord-auto-bot" : slug), publicProduct(), publishedRelease(), eq(releases.channel, query.channel)));
  const grouped = new Map<string, {
    id: string; version: string; channel: typeof releases.$inferSelect.channel; releaseNotes: string;
    publishedAt: Date | null; minimumSupportedVersion: string | null; forceUpdate: boolean;
    updateAvailable: boolean | null; updateRequired: boolean;
    artifacts: (NonNullable<(typeof rows)[number]["artifact"]> & { downloadUrl: string })[];
  }>();
  for (const { release, artifact } of rows) {
    if (!artifact && (query.platform || query.architecture)) continue;
    let item = grouped.get(release.id);
    if (!item) {
      const newer = query.currentVersion ? compareVersions(release.version, query.currentVersion) : null;
      const belowMinimum = query.currentVersion && release.minimumSupportedVersion
        ? compareVersions(query.currentVersion, release.minimumSupportedVersion) : null;
      item = {
        id: release.id, version: release.version, channel: release.channel, releaseNotes: release.releaseNotes,
        publishedAt: release.publishedAt, minimumSupportedVersion: release.minimumSupportedVersion,
        forceUpdate: release.forceUpdate, updateAvailable: newer === null ? null : newer > 0,
        updateRequired: newer !== null && newer > 0 && (release.forceUpdate || (belowMinimum !== null && belowMinimum < 0)),
        artifacts: [],
      };
      grouped.set(release.id, item);
    }
    if (artifact) item.artifacts.push({ ...artifact, downloadUrl: `/api/v1/downloads/${artifact.id}` });
  }
  return [...grouped.values()].sort((a, b) => (compareVersions(b.version, a.version) || 0) ||
    (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0));
}

export async function latestRelease(slug: string, search: URLSearchParams, allowInternal = false) {
  return (await listReleases(slug, search, allowInternal))[0] ?? null;
}

function attachmentName(name: string) {
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="download"; filename*=UTF-8''${encoded}`;
}

const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const missing = () => new Response(null, { status: 404, headers: privateHeaders });

export async function downloadArtifact(id: string, allowInternal = false, authorizedSha?:string) {
  if (!process.env.DATABASE_URL || !uuid.safeParse(id).success) return missing();
  const [row] = await getDb().select({ artifact: artifacts, channel: releases.channel }).from(artifacts)
    .innerJoin(releases, eq(releases.id, artifacts.releaseId))
    .innerJoin(projects, eq(projects.id, releases.projectId))
    .where(and(eq(artifacts.id, id), publicProduct(), publishedRelease(!!authorizedSha))).limit(1);
  if (!row || (authorizedSha ? row.artifact.sha256!==authorizedSha : !(await channelAllowed(row.channel, allowInternal)))) return missing();
  const file = row.artifact;
  const external = safeHttps(file.externalUrl);
  if (external && row.channel === "stable") return new Response(null, { status: 302, headers: { ...privateHeaders, Location: external } });
  if (!file.storageKey) return missing();
  const stream = await openStoredFile(file.storageKey);
  return new Response(stream, {
    headers: {
      ...privateHeaders, "Content-Type": "application/octet-stream", "Content-Length": String(file.size),
      "Content-Disposition": attachmentName(file.fileName), "X-Checksum-Sha256": file.sha256,
    },
  });
}

export async function publicMedia(id: string, allowDraft = false,width=0) {
  if (!process.env.DATABASE_URL || !uuid.safeParse(id).success) return missing();
  const [file] = await getDb().select().from(media)
    .where(and(eq(media.id, id), isNull(media.deletedAt), allowDraft ? undefined : and(ne(media.status,"archived"),or(eq(media.status,"published"),sql`exists (select 1 from ${projects} where ${projects.coverMediaId}=${media.id} and ${publicProduct()})`))))
    .limit(1);
  if (!file || !["image/png", "image/jpeg", "image/webp"].includes(file.mimeType)) return missing();
  if([160,480,960].includes(width)){
   const bytes=await new Response(await openStoredFile(file.key)).arrayBuffer()
   const out=await sharp(Buffer.from(bytes),{limitInputPixels:32000000}).rotate().resize({width,withoutEnlargement:true}).webp({quality:82}).toBuffer()
   return new Response(new Uint8Array(out),{headers:{...privateHeaders,"Content-Type":"image/webp"}})
  }
  return new Response(await openStoredFile(file.key), {
    headers: { ...privateHeaders, "Content-Type": file.mimeType, "Content-Length": String(file.size) },
  });
}

export async function downloadProducts(slug?: string) {
  if (!process.env.DATABASE_URL) return [];
  const rows = await getDb().selectDistinct({
    id: projects.id, content: projects.content, coverMediaId: projects.coverMediaId,
    version: releases.version, publishedAt: releases.publishedAt,
  }).from(projects).innerJoin(releases, eq(releases.projectId, projects.id))
    .innerJoin(artifacts, eq(artifacts.releaseId, releases.id))
    .where(and(publicProduct(), publishedRelease(), eq(releases.channel, "stable"), slug ? eq(projects.id, slug) : undefined));
  const latest = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const current = latest.get(row.id);
    if (!current || ((compareVersions(row.version, current.version) || 0) ||
      (row.publishedAt?.getTime() ?? 0) - (current.publishedAt?.getTime() ?? 0)) > 0) latest.set(row.id, row);
  }
  return [...latest.values()].map(({ id, content, coverMediaId, version, publishedAt }) => ({
    id, name: typeof content.name === "string" ? content.name : id,
    image: coverMediaId ? `/api/files/${coverMediaId}` : safeHttps(content.image),
    description: typeof content.description === "string" ? content.description : "",
    installInstructions: typeof content.installInstructions === "string" ? content.installInstructions : "",
    systemRequirements: typeof content.systemRequirements === "string" ? content.systemRequirements : "",
    version, publishedAt,
  })).sort((left, right) => left.name.localeCompare(right.name, "zh-TW"));
}
async function quota(tx: Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0],bytes:number){
 const limit=Number(process.env.KU_STORAGE_LIMIT_BYTES||10*1024**3)
 await tx.execute(sql`select pg_advisory_xact_lock(421045)`)
 const result=await tx.execute(sql`select (select coalesce(sum(size),0) from artifacts)+(select coalesce(sum(size),0) from media) as used`)
 if(!Number.isSafeInteger(limit)||Number(result.rows[0].used)+bytes>limit)throw new StorageValidationError('儲存空間不足。',413)
}
const state = z.enum(["draft", "published", "archived"]);
const approvedVersion = versionSchema;
const releaseInput = z.object({
  projectId: z.string().min(1).max(120), version: approvedVersion,
  channel: z.enum(["stable", "beta", "alpha", "internal","development"]),
  releaseNotes: z.string().max(20000).default(""),
  minimumSupportedVersion: approvedVersion.or(z.literal("")).nullable().optional(),
  forceUpdate: z.boolean().default(false), status: state.default("draft"),
});

export async function adminDistributionList(resource: "releases" | "media") {
  const db = getDb();
  return resource === "releases"
    ? db.select().from(releases).where(isNull(releases.deletedAt)).orderBy(desc(releases.updatedAt)).limit(200)
    : db.select().from(media).where(isNull(media.deletedAt)).orderBy(desc(media.updatedAt)).limit(200);
}

export async function saveRelease(input: unknown, id?: string) {
  const values = releaseInput.parse(input);
  const minimum = values.minimumSupportedVersion || null;
  if (minimum && compareVersions(minimum, values.version)! > 0) {
    throw new StorageValidationError("最低相容版本不得高於發布版本。");
  }
  const db = getDb();
  const fields = { ...values, minimumSupportedVersion: minimum, updatedAt: new Date() };
  if (!id) {
    const [created] = await db.insert(releases).values({
      ...fields, publishedAt: values.status === "published" ? new Date() : null,
    }).returning();
    return created;
  }
  const [updated] = await db.update(releases).set({
    ...fields,
    publishedAt: values.status === "published" ? sql`coalesce(${releases.publishedAt}, now())` : null,
  }).where(and(eq(releases.id, uuid.parse(id)), isNull(releases.deletedAt))).returning();
  if (!updated) throw new StorageValidationError("找不到版本。", 404);
  return updated;
}

const mediaInput = z.object({ name: z.string(), alt: z.string().max(500).default(""), status: state.default("draft") });
const artifactInput = z.object({ name: z.string(), releaseId: uuid, platform: dimension.unwrap(), architecture: dimension.unwrap() });

export async function saveDistributionFile(resource: "artifacts" | "media", input: unknown, body: ReadableStream<Uint8Array>) {
  const db = getDb();
  if (resource === "media") {
    const values = mediaInput.parse(input);
    const file = await storeFile(body, values.name, "media");
    try {
      return await db.transaction(async tx=>{await quota(tx,file.sizeBytes);const [created] = await tx.insert(media).values({
        key: file.storageKey, mimeType: file.mimeType, size: file.sizeBytes, alt: values.alt, status: values.status,
      }).returning();
      return created;});
    } catch (error) {
      await removeStoredFile(file.storageKey);
      throw error;
    }
  }
  const values = artifactInput.parse(input);
  const [release] = await db.select({ id: releases.id,product:releases.projectId }).from(releases)
    .where(and(eq(releases.id, values.releaseId), eq(releases.status, "draft"), isNull(releases.deletedAt))).limit(1);
  if (!release) throw new StorageValidationError("只能上傳檔案至草稿版本。", 409);
  const file = await storeFile(body, values.name, "artifact");
  try {
    const publisher=file.originalName.toLowerCase().endsWith('.apk')?await verifyApk(file.storageKey,release.product):null
    return await db.transaction(async (tx) => {
      await quota(tx,file.sizeBytes)
      const [draft] = await tx.select({ id: releases.id }).from(releases)
        .where(and(eq(releases.id, values.releaseId), eq(releases.status, "draft"), isNull(releases.deletedAt))).for("update");
      if (!draft) throw new StorageValidationError("版本已離開草稿狀態。", 409);
      const [created] = await tx.insert(artifacts).values({
        releaseId: values.releaseId, fileName: file.originalName, platform: values.platform,
        architecture: values.architecture, mimeType: file.mimeType, size: file.sizeBytes, sha256: file.sha256,
        storageKey: file.storageKey,publisherSha256:publisher,
      }).returning();
      return created;
    });
  } catch (error) {
    await removeStoredFile(file.storageKey);
    throw error;
  }
}

export async function setMediaStatus(id: string, status: unknown, alt?: unknown) {
  const parsedId = uuid.parse(id);
  const parsed = state.parse(status);
  return getDb().transaction(async (tx) => {
    if (parsed === "archived") {
      const [used] = await tx.select({ id: projects.id }).from(projects)
        .where(and(eq(projects.coverMediaId, parsedId), isNull(projects.deletedAt))).limit(1);
      if (used) throw new StorageValidationError("媒體仍被產品引用。", 409);
      const [branding] = await tx.select({ key: siteSettings.key }).from(siteSettings)
        .where(and(eq(siteSettings.key, "site"), sql`${siteSettings.value}->>'brandMediaId' = ${parsedId}`)).limit(1);
      if (branding) throw new StorageValidationError("媒體仍被網站品牌引用。", 409);
    }
    const [updated] = await tx.update(media).set({
      status: parsed, alt: z.string().max(500).optional().parse(alt), updatedAt: new Date(),
    }).where(eq(media.id, parsedId)).returning();
    if (!updated) throw new StorageValidationError("找不到媒體。", 404);
    return updated;
  });
}

export async function saveExternalArtifact(input: unknown) {
  const values = artifactInput.extend({ url: z.string().max(2048) }).parse(input);
  const url = safeHttps(values.url);
  if (!url) throw new StorageValidationError("商店入口須使用 HTTPS。");
  return getDb().transaction(async (tx) => {
    const [draft] = await tx.select({ channel: releases.channel }).from(releases)
      .where(and(eq(releases.id, values.releaseId), eq(releases.status, "draft"), isNull(releases.deletedAt))).for("update");
    if (!draft || ["internal","development"].includes(draft.channel)) throw new StorageValidationError("外部商店僅支援可公開的草稿版本。", 409);
    const [created] = await tx.insert(artifacts).values({
      releaseId: values.releaseId, fileName: values.name, platform: values.platform,
      architecture: values.architecture, mimeType: "text/uri-list", size: 0, sha256: "", externalUrl: url,
    }).returning();
    return created;
  });
}
