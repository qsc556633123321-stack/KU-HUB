import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CatalogCard, ProjectCover, projectHref, projectName } from "@/components/catalog";
import { getPublicCatalog } from "@/platform/content";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ section: string; slug: string }> };

async function lookup(params: Props["params"]) {
  const { section, slug } = await params;
  const catalog = await getPublicCatalog();
  if (section === "products") return { section, project: catalog.getProduct(slug) } as const;
  if (section === "projects") return { section, project: catalog.getProject(slug) } as const;
  notFound();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section, project } = await lookup(params);
  return project ? { title: project.seoTitle || projectName(project), description: project.seoDescription || project.description, alternates: { canonical: projectHref(project, section) } } : {};
}

export default async function Detail({ params }: Props) {
  const { section, project } = await lookup(params);
  if (!project) notFound();
  const related = (await getPublicCatalog()).listProjects().filter((item) => item.id !== project.id &&
    (item.domain === project.domain || item.category === project.category)).slice(0, 3);
  return <article className="container page-section detail-content">
    <Link href={`/${section}`} className="text-link">{section === "products" ? "返回產品中心" : "返回專案中心"}</Link>
    <p className="eyebrow">{project.domain}</p>
    <h1>{projectName(project)}</h1><p className="muted">{project.description}</p>
    <div className="catalog-tags"><span className="pill">{project.status}</span><span className="pill">{project.version}</span>{project.lastUpdated && <time dateTime={project.lastUpdated}>{project.lastUpdated}</time>}</div>
    <div className="catalog-tags">
      {project.production && <a className="button button-primary" href={project.production}>開啟正式產品</a>}
      {project.id === "discord-auto-bot" && <Link className="button button-primary" href="/assistant">開啟 KU AI 工作台</Link>}
      {project.demo && project.demo !== project.production && <a className="button" href={project.demo}>線上 Demo</a>}
      {project.github && <a className="button" href={project.github}>GitHub</a>}
    </div>
    {project.image ? <figure className="catalog-media">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={project.image} alt={`${project.name} 封面`} referrerPolicy="no-referrer" />
    </figure> : <ProjectCover project={project} />}
    {project.longDescription && project.longDescription !== project.description && <section className="card detail-block"><h2>專案介紹</h2><p>{project.longDescription}</p></section>}
    {[[ "亮點", project.highlights ], [ "核心功能", project.features ]].map(([label, entries]) =>
      Array.isArray(entries) && entries.length > 0 && <section className="card detail-block" key={String(label)}><h2>{label}</h2><ul>{entries.map((entry) => <li key={entry}>{entry}</li>)}</ul></section>
    )}
    {project.technologies.length > 0 && <section className="card detail-block"><h2>技術組合</h2><div className="catalog-tags">{project.technologies.map((tag) => <span key={tag} className="pill">{tag}</span>)}</div></section>}
    {project.architecture && <section className="card detail-block"><h2>系統架構</h2><p>{project.architecture}</p></section>}
    {project.screenshots.length > 0 && <section className="card detail-block"><h2>操作截圖</h2><div className="card-grid">{project.screenshots.map((shot) => <figure className="catalog-media" key={shot.url}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={shot.url} alt={shot.alt} loading="lazy" referrerPolicy="no-referrer" /><figcaption>{shot.alt}</figcaption></figure>)}</div></section>}
    {project.changelog.length > 0 && <section className="card detail-block"><h2>更新紀錄</h2><ul>{project.changelog.map((entry) => <li key={`${entry.date}-${entry.version}-${entry.description}`}><span>{entry.version}</span>{entry.date && <> · <time dateTime={entry.date}>{entry.date}</time></>}<p>{entry.description}</p></li>)}</ul></section>}
    {related.length > 0 && <section className="page-section"><h2>相關專案</h2><div className="card-grid">{related.map((item) => <CatalogCard key={item.id} project={item} />)}</div></section>}
  </article>;
}
