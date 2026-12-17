import { z } from "zod";
import source from "../../data/projects.json";
import announcementSource from "../../data/announcements.json";

export const projectCategories = ["Web App", "AI Tools", "Game Development", "Automation", "Bot", "Other"] as const;
export const projectStatuses = ["正式上線", "開發中", "測試中", "已完成", "暫停開發", "資料待補"] as const;
export const catalogSorts = ["newest", "oldest", "name"] as const;
const kuAiProjectId = "discord-auto-bot";

const publicText = z.string().trim();
const publicList = z.array(publicText.min(1)).default([]);
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const date = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(value);
});
const optionalDate = z.union([date, z.literal("")]).default("");
const httpsUrl = publicText.min(1).refine((value) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}).transform((value) => new URL(value).href);
const optionalUrl = z.union([httpsUrl, z.literal("")]).default("");

export const projectRecord = z.object({
  id: slug,
  name: publicText.min(1),
  category: z.enum(projectCategories).default("Other"),
  description: publicText.default(""),
  longDescription: publicText.default(""),
  version: publicText.default(""),
  status: z.enum(projectStatuses).default("資料待補"),
  technologies: publicList,
  image: optionalUrl,
  github: optionalUrl,
  demo: optionalUrl,
  featured: z.boolean().default(false),
  lastUpdated: optionalDate,
  type: publicText.default(""),
  domain: publicText.default(""),
  visibility: z.literal("public").default("public"),
  sourceVisibility: z.enum(["public", "private", "unconfirmed"]).optional(),
  developmentStage: publicText.default(""),
  links: z.object({
    github: optionalUrl,
    demo: optionalUrl,
    production: optionalUrl,
  }).strict().optional(),
  highlights: publicList,
  features: publicList,
  screenshots: z.array(z.object({
    url: httpsUrl,
    alt: publicText.min(1),
  }).strict()).default([]),
  architecture: publicText.default(""),
  changelog: z.array(z.object({
    date: optionalDate,
    version: publicText.default(""),
    description: publicText.min(1),
  }).strict()).default([]),
  labs: z.boolean().default(false),
  isProduct: z.boolean().default(false),
  seoTitle: publicText.default(""),
  seoDescription: publicText.default(""),
  platforms: publicList,
  installInstructions: publicText.default(""),
  systemRequirements: publicText.default(""),
}).strict().transform((record) => {
  const sourceVisibility = record.sourceVisibility ?? (record.github || record.links?.github ? "public" : "unconfirmed");
  const github = sourceVisibility === "public" ? record.links?.github || record.github : "";
  const demo = record.links?.demo || record.demo;
  const production = record.links?.production || (record.status === "正式上線" ? demo : "");
  const productSlug = record.id === kuAiProjectId ? "ku-ai" : (record.isProduct || (record.status === "正式上線" && production)) ? record.id : "";
  return {
    ...record,
    domain: record.domain || record.category,
    version: record.version || "版本未提供",
    developmentStage: record.developmentStage || (record.status === "正式上線" ? "production" : ""),
    sourceVisibility,
    github,
    demo,
    production,
    productSlug,
    links: { github, demo, production },
  };
});

export type Project = z.output<typeof projectRecord>;
export type CatalogSort = (typeof catalogSorts)[number];

export const catalogQuerySchema = z.object({
  q: publicText.max(160).optional(),
  category: z.enum(projectCategories).optional(),
  status: z.enum(projectStatuses).optional(),
  domain: publicText.min(1).max(100).optional(),
  sort: z.enum(catalogSorts).optional(),
}).strict();
export type CatalogQuery = z.input<typeof catalogQuerySchema>;

export interface CatalogRepository {
  list(): readonly Project[];
}

export class JsonCatalogRepository implements CatalogRepository {
  private readonly records: readonly Project[];

  constructor(input: unknown) {
    const parsed = z.array(projectRecord).safeParse(input);
    if (!parsed.success) throw new Error("Invalid public catalog data.");
    const ids = new Set(parsed.data.map((project) => project.id));
    if (ids.size !== parsed.data.length) throw new Error("Duplicate public catalog ID.");
    const productSlugs = parsed.data.flatMap(({ productSlug }) => productSlug ? [productSlug] : []);
    if (new Set(productSlugs).size !== productSlugs.length) throw new Error("Duplicate public product slug.");
    this.records = parsed.data;
  }

  list(): readonly Project[] {
    return this.records;
  }
}

const announcements = z.array(z.object({
  projectId: slug,
  date,
  version: publicText.min(1),
  description: publicText.min(1),
}).strict()).parse(announcementSource);

export interface CatalogUpdate {
  kind: "release" | "catalog" | "announcement";
  projectId: string;
  projectName: string;
  date: string;
  version: string;
  description: string;
}

function searchable(text: string) {
  return text.normalize("NFKC").toLowerCase();
}

function compareProjects(a: Project, b: Project, sort: CatalogSort) {
  if (sort !== "name") {
    if (!a.lastUpdated && b.lastUpdated) return 1;
    if (a.lastUpdated && !b.lastUpdated) return -1;
    const order = a.lastUpdated.localeCompare(b.lastUpdated);
    if (order) return sort === "newest" ? -order : order;
  }
  return a.name.localeCompare(b.name, "zh-Hant") || a.id.localeCompare(b.id);
}

function filterProjects(entries: readonly Project[], query: CatalogQuery) {
    const tokens = searchable(query.q ?? "").split(/\s+/).filter(Boolean);
    return entries.filter((project) => {
      if (query.category && query.category !== project.category) return false;
      if (query.status && query.status !== project.status) return false;
      if (query.domain && query.domain !== project.domain) return false;
      if (!tokens.length) return true;
      const haystack = searchable([
        project.id, project.productSlug, project.name, project.id === kuAiProjectId ? "DiscordAutoBot" : "", project.category, project.type, project.domain,
        project.status, project.description, project.longDescription, ...project.technologies,
        ...project.features, ...project.highlights,
      ].join(" "));
      return tokens.every((token) => haystack.includes(token));
    }).sort((a, b) => compareProjects(a, b, query.sort ?? "newest"));
}

export function createCatalog(repository: CatalogRepository, notices = announcements) {
  const projects = repository.list();
  const products = projects.filter((project) => project.productSlug);
  const labs = projects.filter((project) => project.labs);
  return {
    listProjects(query: CatalogQuery = {}) {
      return filterProjects(projects, query);
    },

    listProducts(query?: CatalogQuery) {
      return query ? filterProjects(products, query) : [...products];
    },

    getProject(id: string) {
      return projects.find((project) => project.id === id);
    },

    getProduct(id: string) {
      return products.find((project) => project.productSlug === id || project.id === id);
    },

    listLabs() {
      return [...labs];
    },

    getStats() {
      return {
        projectCount: projects.length,
        productCount: products.length,
        domainCount: new Set(projects.map((project) => project.domain)).size,
        featuredCount: projects.filter((project) => project.featured).length,
        liveCount: products.filter((project) => project.status === "正式上線" && project.production).length,
        labCount: labs.length,
      };
    },

    getEcosystem() {
      const groups = new Map<string, Project[]>();
      for (const project of projects) {
        const group = groups.get(project.domain) ?? [];
        group.push(project);
        groups.set(project.domain, group);
      }
      return [...groups].sort(([a], [b]) => a.localeCompare(b, "zh-Hant"))
        .map(([domain, projects]) => ({ domain, projects }));
    },

    getUpdates(): CatalogUpdate[] {
      const changes = projects.flatMap((project) => {
        const records = project.changelog.filter((entry) => entry.date);
        const updates: CatalogUpdate[] = records.map((record) => ({
          kind: "release",
          ...record,
          projectId: project.id,
          projectName: project.name,
        }));
        if (project.lastUpdated && !records.some((entry) => entry.date === project.lastUpdated)) {
          updates.push({
            kind: "catalog",
            projectId: project.id,
            projectName: project.name,
            date: project.lastUpdated,
            version: "",
            description: "專案資料更新",
          });
        }
        return updates;
      });
      for (const notice of notices) {
        const project = projects.find(({ id }) => id === notice.projectId);
        if (project) changes.push({ ...notice, kind: "announcement", projectName: project.name });
      }
      return changes.sort((a, b) => b.date.localeCompare(a.date) || a.projectId.localeCompare(b.projectId));
    },
  };
}

export const catalog = createCatalog(new JsonCatalogRepository(source));
export const { listProjects, listProducts, getProject, getProduct, listLabs, getStats, getEcosystem, getUpdates } = catalog;
