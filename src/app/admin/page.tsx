import Link from "next/link";
import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { currentAdmin, listAudit, can } from "@/platform/auth";
import { getStatuses } from "@/core/status";
import { adminList } from "@/platform/content";
import { getDb } from "@/platform/db";
import { media, projects, releases, artifacts } from "@/platform/schema";

export default async function AdminDashboard() {
  const admin = await currentAdmin().catch(() => null);
  if (!admin) redirect("/admin/login");
  const db = getDb();
  const [inventory, versions, images, binaries, announcements, audit, status] = await Promise.all([
    db.select({ state: projects.status, count: sql<number>`count(*)::int` }).from(projects)
      .where(sql`${projects.deletedAt} is null`).groupBy(projects.status),
    db.select({ count: sql<number>`count(*)::int` }).from(releases).where(sql`${releases.deletedAt} is null`),
    db.select({ size: sql<number>`coalesce(sum(${media.size}),0)::float8` }).from(media),
    db.select({ size: sql<number>`coalesce(sum(${artifacts.size}),0)::float8` }).from(artifacts),
    adminList("announcements"),
    can(admin.role, "publish") ? listAudit() : [],
    getStatuses(),
  ]);
  const counts = new Map(inventory.map((entry) => [entry.state, entry.count]));
  const bytes = (images[0]?.size ?? 0) + (binaries[0]?.size ?? 0);
  return <>
    <p className="admin-crumb">管理平台 / 總覽</p>
    <h1>管理儀表板</h1>
    <div className="admin-stats">
      {[
        ["已發布產品", counts.get("published") ?? 0], ["草稿產品", counts.get("draft") ?? 0],
        ["版本", versions[0]?.count ?? 0], ["已使用儲存", `${(bytes / 1024 / 1024).toFixed(2)} MiB`],
      ].map(([label, value]) => <article className="admin-panel" key={label}><h2>{label}</h2><strong>{value}</strong></article>)}
    </div>
    <div className="admin-stats">
      <section className="admin-panel"><h2>最新公告</h2>
        {announcements.items.length ? <ul>{announcements.items.slice(0, 4).map((entry) =>
          <li key={String(entry.id)}><Link href={`/admin/announcements?edit=${encodeURIComponent(String(entry.id))}`}>{String(entry.title ?? "")}</Link></li>)}</ul> :
          <p>目前沒有公告。</p>}
      </section>
      {can(admin.role, "publish") && <section className="admin-panel"><h2>最新操作</h2>
        {audit.length ? <ul>{audit.slice(0, 4).map((entry) => <li key={entry.id}>{entry.summary}</li>)}</ul> : <p>目前無操作紀錄。</p>}
        <Link href="/admin/audit">查看稽核紀錄</Link>
      </section>}
      <section className="admin-panel"><h2>待處理項目</h2><p>{counts.get("draft") ?? 0} 筆產品草稿待檢視。</p><Link href="/admin/products">檢視產品</Link></section>
      <section className="admin-panel"><h2>服務狀態</h2>
        <ul>{status.map((entry) => <li key={entry.id}>{entry.name} · {{
          operational: "正常", degraded: "部分異常", unavailable: "無法使用",
          maintenance: "維護中", unknown: "未知", "not-configured": "尚未設定",
        }[entry.state]}</li>)}</ul>
        <Link href="/status">查看目前監控結果</Link>
      </section>
    </div>
  </>;
}
