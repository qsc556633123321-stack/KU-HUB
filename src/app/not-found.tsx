import Link from "next/link";

export default function NotFound() {
  return <section className="container page-section"><p className="eyebrow">404</p><h1>找不到頁面</h1><p className="muted">請從目錄瀏覽公開項目。</p><Link className="button button-primary" href="/projects">回到專案中心</Link></section>;
}
