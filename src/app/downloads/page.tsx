import Link from "next/link";
import { downloadProducts } from "@/platform/distribution";

export const dynamic = "force-dynamic";

export default async function DownloadsPage() {
  const products = await downloadProducts();
  return <section className="container page-section">
    <p className="eyebrow">KUHUB DISTRIBUTION</p>
    <h1>下載中心</h1>
    <p className="muted">瀏覽正式發行的安裝檔、版本資訊與系統需求。</p>
    {products.length ? <div className="card-grid">{products.map((product) => <article className="card detail-block" key={product.id}>
      {product.image && <div role="img" aria-label={product.name} className="card" style={{ backgroundImage: `url("${encodeURI(product.image).replace(/"/g, "%22")}")`, backgroundSize: "cover", backgroundPosition: "center", aspectRatio: "16 / 9" }} />}
      <h2><Link href={`/downloads/${encodeURIComponent(product.id)}`}>{product.name}</Link></h2>
      <p>{product.description}</p>
      <p className="muted">最新版本 {product.version}{product.publishedAt && <> · <time dateTime={product.publishedAt.toISOString()}>{new Intl.DateTimeFormat("zh-TW", { dateStyle: "medium", timeZone: "Asia/Taipei" }).format(product.publishedAt)}</time></>}</p>
    </article>)}</div> : <p className="empty-state">目前沒有公開的安裝檔。</p>}
  </section>;
}
