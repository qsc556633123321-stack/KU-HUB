import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/platform/db";
import { projects, siteSettings } from "@/platform/schema";
import { projectCategories, projectStatuses } from "@/core/catalog";
import { adminGet, adminList } from "@/platform/content";
import { can, currentAdmin, listAdmins, listAudit } from "@/platform/auth";
import { adminDistributionList } from "@/platform/distribution";
import { Editor, Upload } from "../forms";
import { modules, type Module } from "../modules";

const fields = {
  products: [
    { key: "id", label: "公開 ID", required: true }, { key: "name", label: "產品名稱", required: true },
    { key: "description", label: "摘要", type: "textarea" }, { key: "longDescription", label: "詳細說明", type: "textarea" },
    { key: "category", label: "分類", choices: projectCategories }, { key: "domain", label: "技術領域" },
    { key: "status", label: "開發狀態", choices: projectStatuses }, { key: "version", label: "顯示版本" },
    { key: "technologies", label: "技術與標籤（逗號分隔）", type: "list" },
    { key: "installInstructions", label: "安裝說明", type: "textarea" },
    { key: "systemRequirements", label: "系統需求", type: "textarea" },
    { key: "platforms", label: "支援平台（逗號分隔）", type: "list" },
    { key: "featured", label: "精選", type: "boolean" }, { key: "labs", label: "列入實驗室", type: "boolean" },
    { key: "developmentStage", label: "開發階段", choices: ["", "concept", "prototype", "alpha", "beta", "released", "production", "unconfirmed"] },
    { key: "sortOrder", label: "排序", type: "number" },
    { key: "visibility", label: "公開範圍", choices: ["public", "private"] },
    { key: "mediaId", label: "封面媒體 ID" }, { key: "image", label: "外部封面網址", type: "url" },
    { key: "production", label: "正式服務網址", type: "url" }, { key: "github", label: "公開 GitHub", type: "url" },
    { key: "seoTitle", label: "SEO 標題" }, { key: "seoDescription", label: "SEO 摘要" },
  ],
  announcements: [
    { key: "title", label: "標題", required: true }, { key: "summary", label: "摘要" },
    { key: "body", label: "內文（Markdown）", type: "textarea", required: true }, { key: "category", label: "分類" },
    { key: "projectId", label: "關聯產品 ID" }, { key: "pinned", label: "置頂", type: "boolean" },
    { key: "publishedAt", label: "排程發布（台北時間）", type: "datetime-local" },
  ],
  homepage: [
    { key: "id", label: "區塊 ID", required: true }, { key: "title", label: "標題" },
    { key: "description", label: "介紹" }, { key: "href", label: "站內快速入口" },
    { key: "productIds", label: "產品 ID（逗號分隔）", type: "list" },
    { key: "sortOrder", label: "排序", type: "number" }, { key: "enabled", label: "顯示區塊", type: "boolean" },
  ],
  settings: [
    { key: "id", label: "設定 ID", required: true }, { key: "name", label: "網站名稱", required: true },
    { key: "description", label: "SEO 摘要" }, { key: "contactUrl", label: "聯絡網址", type: "url" },
    { key: "brandMediaId", label: "品牌媒體 ID" }, { key: "maintenance", label: "維護模式", type: "boolean" },
    { key: "betaEnabled", label: "測試功能開關", type: "boolean" },
  ],
  releases: [
    { key: "projectId", label: "產品 ID", required: true }, { key: "version", label: "語意版本", required: true },
    { key: "channel", label: "發布通道", choices: ["stable", "beta", "alpha", "internal","development"] },
    { key: "releaseNotes", label: "更新說明", type: "textarea" }, { key: "minimumSupportedVersion", label: "最低相容版本" },
    { key: "forceUpdate", label: "強制更新", type: "boolean" },
    { key: "status", label: "目前狀態", choices: ["draft", "published", "archived"] },
  ],
  media: [
    { key: "alt", label: "替代文字" },
    { key: "status", label: "目前狀態", choices: ["draft", "published", "archived"] },
  ],
  admins: [
    { key: "email", label: "電子郵件", type: "email" }, { key: "name", label: "顯示名稱", required: true },
    { key: "role", label: "角色", choices: ["viewer", "editor", "admin", "owner"] },
    { key: "password", label: "密碼（至少 14 字元）", type: "password" },
    { key: "enabled", label: "啟用帳號", type: "boolean" },
  ],
} as const;

function label(row: Record<string, unknown>) {
  return String(row.name ?? row.title ?? row.version ?? row.alt ?? row.email ?? row.summary ?? row.id ?? row.key ?? "");
}

export default async function AdminModule({ params, searchParams }: {
  params: Promise<{ resource: string }>;
  searchParams: Promise<{ q?: string; page?: string; edit?: string }>;
}) {
  const { resource } = await params;
  if (!Object.hasOwn(modules, resource)) notFound();
  const key = resource as Module;
  const admin = await currentAdmin().catch(() => null);
  if (!admin) redirect("/admin/login");
  if ((key === "admins" && !can(admin.role, "manage-admins")) || (key === "audit" && !can(admin.role, "publish"))) notFound();

  const { q, page, edit } = await searchParams;
  const pageNumber = Math.max(1, Math.min(1000, Math.floor(Number(page) || 1)));
  const search = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const publishing = can(admin.role, "publish");
  const simple = key === "products" || key === "announcements" || key === "homepage" || key === "settings";
  const dataset = simple ? await adminList(key, search, pageNumber) : null;
  const allRows: Record<string, unknown>[] = dataset?.items ?? (key === "admins" ? await listAdmins() :
    key === "audit" ? await listAudit() : key === "media" || key === "releases" ? await adminDistributionList(key) : []);
  const filtered = dataset ? allRows : allRows.filter((row) => !search || `${label(row)} ${String(row.id)}`.toLowerCase().includes(search.toLowerCase()));
  const rows = dataset ? allRows : filtered.slice(Math.max(0, pageNumber - 1) * 20, Math.max(0, pageNumber - 1) * 20 + 20);
  const pages = Math.ceil((dataset?.total ?? filtered.length) / (dataset?.pageSize ?? 20));
  const requestedId = key === "settings" ? "site" : typeof edit === "string" ? edit : undefined;
  const existing = requestedId ? simple ? await adminGet(key, requestedId) : allRows.find((row) => row.id === requestedId) : undefined;
  const mediaReferences = key === "media" && requestedId && existing ? await Promise.all([
    getDb().select({ id: projects.id }).from(projects)
      .where(and(eq(projects.coverMediaId, requestedId), isNull(projects.deletedAt))),
    getDb().select({ key: siteSettings.key }).from(siteSettings)
      .where(sql`${siteSettings.value}->>'brandMediaId' = ${requestedId}`),
  ]) : null;
  const editable = key === "admins" ? can(admin.role, "manage-admins") :
    ["homepage", "settings", "media", "releases"].includes(key) ? publishing :
      can(admin.role, "edit") && (publishing || !existing || existing.publicationStatus === "draft" || existing.status === "draft");
  const defaults = key === "products" ? { sortOrder: 100, status: "開發中", category: "Other", visibility: "public" } :
    key === "admins" ? { enabled: true } : key === "settings" ? { id: "site", name: "KUHUB" } : {};
  const initial = { ...defaults, ...existing, ...(key === "admins" && existing ? { enabled: !existing.disabledAt } : {}) };
  const showEditor = key !== "audit" && (requestedId ? Boolean(existing) || key === "settings" :
    !["homepage", "media"].includes(key));
  const href = (number: number) => `/admin/${key}?${new URLSearchParams({ ...(search ? { q: search } : {}), page: String(number) })}`;
  const actions = key === "products" || key === "announcements"
    ? publishing && existing ? ["save", "preview", "publish", "draft", "archive", "trash", "restore"] :
      publishing ? ["save", "preview", "publish"] : ["save", "preview"]
    : key === "releases" && existing ? ["save", "publish", "withdraw"] :
      key === "media" ? ["save", "publish", "archive", "restore"] : ["save"];

  return <>
    <p className="admin-crumb"><Link href="/admin">管理平台</Link> / {modules[key]}</p>
    <h1>{modules[key]}管理</h1>
    <section className="admin-panel">
      <form className="admin-filter"><label>搜尋 <input type="search" name="q" maxLength={100} defaultValue={search} /></label><button>搜尋</button></form>
      <div className="admin-table-wrap"><table>
        <thead><tr><th>名稱</th><th>識別碼</th><th>狀態</th><th>更新時間</th>{key === "audit" && <><th>操作者</th><th>目標</th><th>種類</th></>}<th>{key === "audit" ? "Request ID" : "操作"}</th></tr></thead>
        <tbody>{rows.map((row, index) => {
          const id = String(row.id ?? row.key ?? "");
          const time = row.updatedAt ?? row.createdAt;
          return <tr key={id || index}><td>{label(row)}</td><td><code>{id}</code></td>
            <td>{String(row.publicationStatus ?? row.status ?? row.role ?? row.outcome ?? "")}</td>
            <td>{time instanceof Date ? time.toLocaleString("zh-TW", { timeZone: "Asia/Taipei" }) : typeof time === "string" ? time : ""}</td>
            {key === "audit" && <><td>{String(row.actorId ?? "")}</td><td>{String(row.targetType ?? "")} {String(row.targetId ?? "")}</td><td>{String(row.action ?? "")}</td></>}
            <td>{key === "audit" ? String(row.requestId ?? "") : id && <Link href={`/admin/${key}?edit=${encodeURIComponent(id)}`}>檢視</Link>}</td></tr>;
        })}</tbody>
      </table></div>
      {!rows.length && <p>目前無符合條件的資料。</p>}
      {pages > 1 && <nav className="admin-actions" aria-label="分頁">
        {pageNumber > 1 && <Link href={href(pageNumber - 1)}>上一頁</Link>}
        <span>第 {pageNumber} / {pages} 頁</span>
        {pageNumber < pages && <Link href={href(pageNumber + 1)}>下一頁</Link>}
      </nav>}
      {requestedId && <Link href={`/admin/${key}`}>返回清單</Link>}
    </section>
    {showEditor && <section className="admin-panel">
      <h2>{requestedId ? "編輯資料" : "新增資料"}</h2>
      {key === "media" && requestedId && existing && <figure className="admin-media-preview">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={"/api/files/" + encodeURIComponent(requestedId) + "?preview=1"} alt={String(existing.alt ?? "")} />
      </figure>}
      {mediaReferences && <section>
        <h3>使用位置</h3>
        {mediaReferences[0].map(({ id }) => <p key={id}><Link href={"/admin/products?edit=" + encodeURIComponent(id)}>產品 {id}</Link></p>)}
        {mediaReferences[1].length > 0 && <p><Link href="/admin/settings">網站品牌</Link></p>}
        {!mediaReferences[0].length && !mediaReferences[1].length && <p>目前無內容引用。</p>}
      </section>}
      {!editable && <p>目前的帳號僅可檢視此紀錄。</p>}
      <Editor key={requestedId ?? "new"} csrf={admin.csrf} resource={key} id={requestedId} fields={fields[key]}
        initial={initial} actions={actions} editable={editable} />
    </section>}
    {publishing && (key === "media" || key === "releases") && <section className="admin-panel">
      <h2>{key === "media" ? "上傳圖片" : "上傳安裝檔"}</h2>
      <Upload csrf={admin.csrf} kind={key === "media" ? "media" : "artifacts"} />
    </section>}
  </>;
}
