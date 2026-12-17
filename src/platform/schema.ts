import { sql } from "drizzle-orm";
import { bigint, boolean, check, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

const utc = (name: string) => timestamp(name, { withTimezone: true });
export const role = pgEnum("admin_role", ["owner","admin","editor","viewer"]);
export const state = pgEnum("publication_status", ["draft","published","archived"]);
export const channel = pgEnum("release_channel", ["stable","beta","alpha","internal","development"]);
export const outcome = pgEnum("audit_outcome", ["success","failure"]);

export const admins = pgTable("admins", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: role("role").notNull(),
  passwordHash: text("password_hash").notNull(),
  disabledAt: utc("disabled_at"),
  createdAt: utc("created_at").notNull().defaultNow(),
  updatedAt: utc("updated_at").notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  adminId: uuid("admin_id").notNull().references(() => admins.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: utc("expires_at").notNull(),
  createdAt: utc("created_at").notNull().defaultNow(),
}, (table) => [
  index("sessions_admin_id_idx").on(table.adminId),
  index("sessions_expires_at_idx").on(table.expiresAt),
]);

export const loginAttempts = pgTable("login_attempts", {
  key: text("key").primaryKey(),
  failures: integer("failures").notNull().default(0),
  lockedUntil: utc("locked_until"),
  updatedAt: utc("updated_at").notNull().defaultNow(),
});

export const media = pgTable("media", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  mimeType: text("mime_type").notNull(),
  size: bigint("size", { mode: "number" }).notNull(),
  alt: text("alt").notNull().default(""),
  status: state("status").notNull().default("draft"),
  createdAt: utc("created_at").notNull().defaultNow(),
  updatedAt: utc("updated_at").notNull().defaultNow(),
  deletedAt: utc("deleted_at"),
});

export const categories = pgTable("categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  createdAt: utc("created_at").notNull().defaultNow(),
  updatedAt: utc("updated_at").notNull().defaultNow(),
});

export const tags = pgTable("tags", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  createdAt: utc("created_at").notNull().defaultNow(),
  updatedAt: utc("updated_at").notNull().defaultNow(),
});

export const projects = pgTable("projects", {
  id: text("id").primaryKey(),
  content: jsonb("content").$type<Record<string, unknown>>().notNull(),
  categoryId: text("category_id").references(() => categories.id),
  coverMediaId: uuid("cover_media_id").references(() => media.id),
  status: state("status").notNull().default("draft"),
  sortOrder: integer("sort_order").notNull().default(0),
  publishedAt: utc("published_at"),
  createdAt: utc("created_at").notNull().defaultNow(),
  updatedAt: utc("updated_at").notNull().defaultNow(),
  deletedAt: utc("deleted_at"),
}, (table) => [
  index("projects_status_published_at_idx").on(table.status, table.publishedAt),
  index("projects_category_id_idx").on(table.categoryId),
  index("projects_cover_media_id_idx").on(table.coverMediaId),
]);

export const projectTags = pgTable("project_tags", {
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  tagId: text("tag_id").notNull().references(() => tags.id, { onDelete: "cascade" }),
}, (table) => [
  primaryKey({ columns: [table.projectId, table.tagId] }),
  index("project_tags_tag_id_idx").on(table.tagId),
]);

export const announcements = pgTable("announcements", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  summary: text("summary").notNull().default(""),
  body: text("body").notNull(),
  category: text("category").notNull().default(""),
  projectId: text("project_id").references(() => projects.id),
  pinned: boolean("pinned").notNull().default(false),
  status: state("status").notNull().default("draft"),
  publishedAt: utc("published_at"),
  createdAt: utc("created_at").notNull().defaultNow(),
  updatedAt: utc("updated_at").notNull().defaultNow(),
  deletedAt: utc("deleted_at"),
}, (table) => [
  index("announcements_status_published_at_idx").on(table.status, table.publishedAt),
  index("announcements_project_id_idx").on(table.projectId),
]);

export const releases = pgTable("releases", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: text("project_id").notNull().references(() => projects.id),
  version: text("version").notNull(),
  channel: channel("channel").notNull(),
  releaseNotes: text("release_notes").notNull().default(""),
  minimumSupportedVersion: text("minimum_supported_version"),
  forceUpdate: boolean("force_update").notNull().default(false),
  status: state("status").notNull().default("draft"),
  publishedAt: utc("published_at"),
  createdAt: utc("created_at").notNull().defaultNow(),
  updatedAt: utc("updated_at").notNull().defaultNow(),
  deletedAt: utc("deleted_at"),
}, (table) => [
  unique("releases_project_id_version_channel_key").on(table.projectId, table.version, table.channel),
  index("releases_status_published_at_idx").on(table.status, table.publishedAt),
]);

export const artifacts = pgTable("artifacts", {
 publisherSha256:text("publisher_sha256"),
  id: uuid("id").primaryKey().defaultRandom(),
  releaseId: uuid("release_id").notNull().references(() => releases.id, { onDelete: "cascade" }),
  platform: text("platform").notNull(),
  architecture: text("architecture").notNull(),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  size: bigint("size", { mode: "number" }).notNull(),
  sha256: text("sha256").notNull(),
  storageKey: text("storage_key"),
  externalUrl: text("external_url"),
  createdAt: utc("created_at").notNull().defaultNow(),
  updatedAt: utc("updated_at").notNull().defaultNow(),
}, (table) => [
  index("artifacts_release_id_idx").on(table.releaseId),
  check("artifacts_location_check", sql`num_nonnulls(${table.storageKey}, ${table.externalUrl}) = 1`),
]);

export const siteSettings = pgTable("site_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: utc("updated_at").notNull().defaultNow(),
});

export const homeSections = pgTable("home_sections", {
  id: text("id").primaryKey(),
  content: jsonb("content").$type<Record<string, unknown>>().notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  enabled: boolean("enabled").notNull().default(true),
  updatedAt: utc("updated_at").notNull().defaultNow(),
});

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorId: uuid("actor_id").references(() => admins.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  summary: text("summary").notNull(),
  outcome: outcome("outcome").notNull(),
  requestId: text("request_id").notNull(),
  createdAt: utc("created_at").notNull().defaultNow(),
}, (table) => [
  index("audit_logs_actor_id_created_at_idx").on(table.actorId, table.createdAt),
  index("audit_logs_request_id_idx").on(table.requestId),
]);

export const migrationRecords = pgTable("migration_records", {
  id: text("id").primaryKey(),
  checksum: text("checksum").notNull(),
  createdAt: utc("created_at").notNull().defaultNow(),
});
