import Link from "next/link";
import { getAssistantIntegration } from "@/core/assistant";
import { getStatuses } from "@/core/status";
import { getHomepage, getPublicCatalog } from "@/platform/content";
import { CatalogCard, projectHref, projectName } from "@/components/catalog";
import { ProductHero } from "@/components/product-hero";

export const dynamic = "force-dynamic";

const statusLabels: Record<string,string> = {
  operational:"正常",degraded:"部分受限",unavailable:"無法連線",maintenance:"維護中",unknown:"尚未確認","not-configured":"尚未設定",
};
const quickLinks = [
  ["/products","探索產品","數位服務與工具"], ["/downloads","下載軟體","版本與檔案校驗"], ["/projects?category=Game%20Development","遊戲中心","遊戲與開發紀錄"],
  ["/labs","測試計畫","實驗與測試階段"], ["/updates","查看更新","公告及版本紀錄"],
];

export default async function Home() {
  const [content,catalog] = await Promise.all([getHomepage(),getPublicCatalog()]);
  const products = catalog.listProducts();
  const assistant = getAssistantIntegration();
  const statuses = content.sections.some((row)=>row.id==="status"&&row.enabled) ? await getStatuses() : [];
  const updates = catalog.getUpdates().slice(0,5);
  const lab = catalog.listLabs().slice(0,3);
  const games = catalog.listProjects({category:"Game Development"}).slice(0,3);
  const tools = products.filter((product)=>product.id!=="discord-auto-bot");
  const featured = products.filter((product)=>product.featured);
  return <main>
    {content.settings.maintenance && <p className="platform-notice" role="status">部分服務維護中，請查看服務狀態。</p>}
    {content.sections.filter(({enabled})=>enabled).map((section)=>{
      const selected = section.productIds?.length ? section.productIds.flatMap((id)=>products.filter((product)=>product.id===id)) : featured.length ? featured : products;
      const baseTitle = section.title || "";
      if (section.id==="hero") return <ProductHero key={section.id} products={(section.productIds?.length ? selected : [...featured,...products.filter((product)=>!product.featured)]).slice(0,6)} title={baseTitle === "探索 KUHUB" ? "把技術變成你能使用的產品。" : baseTitle} description={section.description || content.settings.description || "探索 KUHUB 的產品、應用與遊戲，下載新版本或參與公開測試。"} />;
      if (section.id==="quick") return <nav key={section.id} aria-label={baseTitle} className="container platform-quick" id="projects">{quickLinks.map(([href,title,summary])=><Link href={href} key={href}><strong>{title}</strong><span>{summary}</span></Link>)}</nav>;
      if (section.id==="featured" || section.id==="games" || section.id==="tools" || section.id==="labs") {
        const list = section.id==="featured" ? selected : section.id==="games" ? games : section.id==="tools" ? tools : lab;
        const href = section.href || (section.id==="featured" ? "/products" : section.id==="games" ? "/projects?category=Game%20Development" : section.id==="tools" ? "/products" : "/labs");
        return list.length ? <section key={section.id} id={section.id==="labs"?"lab":section.id} className="container page-section"><div className="heading-row"><h2>{baseTitle}</h2><Link href={href} className="text-link">查看全部</Link></div>{section.description && <p className="muted">{section.description}</p>}
          <div className={section.id==="featured" ? "platform-card-grid" : "card-grid"}>{list.slice(0,4).map((item)=><CatalogCard project={item} area={item.productSlug?"products":"projects"} key={item.id} />)}</div></section> : null;
      }
      if (section.id==="updates") return updates.length ? <section key={section.id} className="container page-section platform-updates" id="updates"><div><p className="eyebrow">KUHUB</p><h2>{baseTitle}</h2><Link href="/updates" className="text-link">瀏覽所有更新</Link></div>
        <ol className="home-update-list">{updates.map((entry)=><li key={`${entry.projectId}-${entry.date}-${entry.description}`}><time dateTime={entry.date}>{entry.date}</time><div><Link href={entry.kind==="announcement"?"/updates":`/projects/${entry.projectId}`}>{entry.projectName} {entry.version}</Link><p>{entry.description.slice(0,155)}</p></div></li>)}</ol></section> : null;
      if (section.id==="assistant") return <section key={section.id} id="ai" className="container page-section"><div className="platform-ai"><div><p className="eyebrow">助理整合</p><h2>{baseTitle}</h2><p>{assistant.message}</p><Link href="/assistant" className="button button-secondary">開啟工作台</Link></div><div className="platform-orbit" aria-hidden="true"/></div></section>;
      if (section.id==="downloads") return <section key={section.id} className="container page-section platform-download"><h2>{baseTitle}</h2><p>{section.description || "查看公開版本、支援平台與 SHA-256 檔案校驗。"}</p><Link href={section.href || "/downloads"} className="button">查看下載</Link></section>;
      return <section key={section.id} className="container page-section" id="status"><div className="heading-row"><h2>{baseTitle}</h2><Link href="/status" className="text-link">查看服務狀態</Link></div><ul className="home-status-list platform-status">{statuses.map((status)=><li key={status.id}><span>{status.name}</span><span className="service-state" data-state={status.state}><i aria-hidden="true"/>{statusLabels[status.state] || "尚未確認"}</span></li>)}</ul></section>;
    })}
    {products.length>0 && <div className="container platform-footer-links">{products.slice(0,4).map((item)=><Link key={item.id} href={projectHref(item,"products")}>{projectName(item)}</Link>)}</div>}
  </main>;
}
