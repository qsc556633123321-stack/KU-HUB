import { notFound } from "next/navigation";
import { CatalogCard } from "@/components/catalog";
import { catalogQuerySchema, projectCategories, projectStatuses } from "@/core/catalog";

import { getPublicCatalog } from "@/platform/content";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ section: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function Directory({ params, searchParams }: Props) {
  const { section } = await params;
  if (section !== "projects" && section !== "products") notFound();
  const products = section === "products";
  const raw = await searchParams;
  const filters = Object.fromEntries(Object.entries(raw).filter(([key, value]) => key !== "page" && value !== ""));
  const parsed = catalogQuerySchema.safeParse(filters);
  const query = parsed.success ? parsed.data : {};
  const catalog = await getPublicCatalog();
  const entries = products ? catalog.listProducts(query) : catalog.listProjects(query);
  const pageSize = 12;
  const page = /^\d{1,5}$/.test(String(raw.page)) ? Math.max(1, Math.min(Math.ceil(entries.length / pageSize) || 1, Number(raw.page))) : 1;
  const pageHref = (direction: number) => {
    const params = new URLSearchParams(Object.entries(query));
    params.set("page", String(page + direction));
    return `/${section}?${params}`;
  };
  return <section className="container page-section">
    <p className="eyebrow">{products ? "PRODUCTS" : "PROJECT DIRECTORY"}</p>
    <h1>{products ? "產品中心" : "專案中心"}</h1>
    <p className="muted">{products ? "瀏覽產品、正式入口與接入中的能力。" : "搜尋 KUHUB 已公開收錄的專案與技術。"}</p>
    <form className="catalog-filters card" action={`/${section}`}>
      <label className="field">搜尋<input className="input" name="q" maxLength={160} type="search" defaultValue={query.q} placeholder="名稱、功能或技術" /></label>
      <label className="field">分類<select className="input" name="category" defaultValue={query.category ?? ""}><option value="">全部分類</option>{projectCategories.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label className="field">狀態<select className="input" name="status" defaultValue={query.status ?? ""}><option value="">全部狀態</option>{projectStatuses.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label className="field">排序<select className="input" name="sort" defaultValue={query.sort ?? "newest"}><option value="newest">最新更新</option><option value="oldest">最早更新</option><option value="name">名稱</option></select></label>
      <button className="button button-primary" type="submit">套用篩選</button>
    </form>
    {!parsed.success && <p role="alert">篩選條件無效，已顯示預設清單。</p>}
    <p className="muted" role="status">共 {entries.length} 項</p>
    {entries.length ? <div className="card-grid">{entries.slice((page-1)*pageSize,page*pageSize).map((project) => <CatalogCard key={project.id} project={project} area={section} />)}</div> :
      <p className="empty-state">找不到符合條件的項目。請修改搜尋或篩選條件。</p>}
    {entries.length > pageSize && <nav className="catalog-tags" aria-label="分頁">{page > 1 && <a className="button" href={pageHref(-1)}>上一頁</a>}<span>第 {page} 頁</span>{page * pageSize < entries.length && <a className="button" href={pageHref(1)}>下一頁</a>}</nav>}
  </section>;
}
