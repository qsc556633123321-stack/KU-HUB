import Link from "next/link";
import { getAssistantIntegration } from "@/core/assistant";
import { getStats, getUpdates, listProducts } from "@/core/catalog";
import { getStatuses } from "@/core/status";

const statusLabels: Record<string, string> = {
  operational: "正常",
  degraded: "部分受限",
  unavailable: "無法連線",
  maintenance: "維護中",
  unknown: "尚未確認",
  "not-configured": "尚未設定",
};

const ecosystemLinks = [
  ["/products", "產品", "正式入口與產品能力"],
  ["/projects", "專案", "公開技術、工具和專案紀錄"],
  ["/labs", "實驗室", "開發中與尚待驗證的方向"],
  ["/updates", "開發動態", "依日期追蹤公開更新"],
  ["/status", "服務狀態", "公共服務的最新探測結果"],
  ["/assistant", "KU AI", "助理與服務整合狀態"],
] as const;

export default async function Home() {
  const products = listProducts();
  const stats = getStats();
  const updates = getUpdates().slice(0, 3);
  const assistant = getAssistantIntegration();
  const statuses = await getStatuses();
  const eventFlow = products.find((product) => product.id === "eventflow");

  return (
    <main>
      <section className="home-hero">
        <div className="container hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">KUHUB V4.0</p>
            <h1>從技術探索<br />到<span>可用的產品</span></h1>
            <p className="hero-intro">KUHUB 匯集數位產品、開發工具和技術實驗，讓成果、進度和服務狀態都能在同一處查找。</p>
            <div className="button-row">
              <Link href="/products" className="button button-primary">探索產品</Link>
              <Link href="/projects" className="button button-secondary">瀏覽公開專案</Link>
            </div>
          </div>

          {eventFlow && (
            <div className="hero-product" aria-label="EventFlow 產品概覽">
              <div className="hero-product-head">
                <p className="eyebrow">活動營運</p>
                <span className="pill">{eventFlow.version}</span>
              </div>
              <p className="hero-product-name">{eventFlow.name}</p>
              <p className="hero-product-summary">{eventFlow.description}</p>
              <div className="flow-diagram" aria-hidden="true">
                <span>活動建立</span><span>線上報名</span><span>現場簽到</span>
              </div>
              <Link href={`/products/${eventFlow.productSlug ?? eventFlow.id}`} className="text-link">了解 EventFlow</Link>
            </div>
          )}
        </div>
      </section>

      <dl className="container home-stats" aria-label="生態系統計">
        <div><dt>公開專案</dt><dd>{stats.projectCount}</dd></div>
        <div><dt>產品</dt><dd>{stats.productCount}</dd></div>
        <div><dt>技術領域</dt><dd>{stats.domainCount}</dd></div>
        <div><dt>實驗室項目</dt><dd>{stats.labCount}</dd></div>
      </dl>

      <section id="products" className="container page-section" aria-labelledby="home-products">
        <div className="section-heading heading-row">
          <div><p className="eyebrow">PRODUCTS</p><h2 id="home-products">主要產品</h2></div>
          <Link href="/products" className="text-link">查看產品目錄</Link>
        </div>
        {products.length ? (
          <div className="home-products-grid">
            {products.slice(0, 3).map((product) => (
              <article className="card home-product-card" key={product.id}>
                <div className="card-kicker"><span className="eyebrow">{product.domain || product.category}</span><span className="pill">{product.status}</span></div>
                <h3>{product.name}</h3>
                <p>{product.description}</p>
                <div className="button-row">
                  <Link className="text-link" href={`/products/${product.productSlug ?? product.id}`}>產品詳情</Link>
                  {product.production && <a className="text-link muted" href={product.production}>正式入口</a>}
                </div>
              </article>
            ))}
          </div>
        ) : <p className="empty-state">目前沒有公開產品。</p>}
      </section>

      <section className="container home-showcase" aria-label="助理與實驗室">
        <article id="ai" className="card assistant-feature">
          <div className="assistant-feature-copy">
            <p className="eyebrow"><span className="assistant-spark" aria-hidden="true" /> ASSISTANT</p>
            <h2>KU AI</h2>
            <p>{assistant.message}</p>
            <Link href="/assistant" className="button button-secondary">查看助理整合</Link>
          </div>
          <div className="assistant-art" aria-hidden="true"><i/><i/><i/><span className="assistant-spark"/></div>
        </article>
        <article id="lab" className="card labs-feature">
          <p className="eyebrow">LABS</p>
          <h2>KUHUB Labs</h2>
          <p>探索多模型整合、開發流程與遊戲原型，查看各項成果的公開進度。</p>
          <Link href="/labs" className="text-link">進入實驗室</Link>
        </article>
      </section>

      <div className="container page-section home-operations">
        <section aria-labelledby="home-updates">
          <div className="section-heading heading-row">
            <div><p className="eyebrow">UPDATES</p><h2 id="home-updates">最新動態</h2></div>
            <Link href="/updates" className="text-link">全部動態</Link>
          </div>
          {updates.length ? (
            <ol className="home-update-list">
              {updates.map((update) => (
                <li key={`${update.projectId}-${update.date}-${update.version}-${update.description}`}>
                  <time dateTime={update.date}>{update.date}</time>
                  <div>
                    <Link href={`/projects/${update.projectId}`}>{update.projectName}</Link>
                    {update.version && <span className="version-label">{update.version}</span>}
                    {update.description && <p>{update.description}</p>}
                  </div>
                </li>
              ))}
            </ol>
          ) : <p className="empty-state">目前沒有已公開的更新紀錄。</p>}
        </section>

        <section aria-labelledby="home-status">
          <div className="section-heading heading-row">
            <div><p className="eyebrow">STATUS</p><h2 id="home-status">服務狀態</h2></div>
            <Link href="/status" className="text-link">查看狀態頁</Link>
          </div>
          <ul className="home-status-list">
            {statuses.map((service) => (
              <li key={service.id}>
                <span>{service.name}</span>
                <span className="service-state" data-state={service.state}>
                  <i aria-hidden="true"/>{statusLabels[service.state] ?? "尚未確認"}
                </span>
              </li>
            ))}
          </ul>
          {!statuses.length && <p className="empty-state">目前沒有公開的探測資料。</p>}
        </section>
      </div>

      <section id="projects" className="ecosystem-band" aria-labelledby="home-ecosystem">
        <div className="container page-section">
          <div className="section-heading"><p className="eyebrow">ECOSYSTEM</p><h2 id="home-ecosystem">探索 KUHUB</h2></div>
          <div className="ecosystem-links">
            {ecosystemLinks.map(([href, label, description]) => (
              <Link href={href} key={href} id={href === "/projects" ? "tools" : undefined}><strong>{label}</strong><span>{description}</span></Link>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
