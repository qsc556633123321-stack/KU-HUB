import Link from "next/link";
import { notFound } from "next/navigation";
import { downloadProducts, listReleases } from "@/platform/distribution";

export const dynamic = "force-dynamic";

const bytes = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 1 });
function fileSize(size: number) {
  if (size >= 1024 ** 2) return `${bytes.format(size / 1024 ** 2)} MiB`;
  if (size >= 1024) return `${bytes.format(size / 1024)} KiB`;
  return `${size} B`;
}
const releaseDate = new Intl.DateTimeFormat("zh-TW", { dateStyle: "medium", timeZone: "Asia/Taipei" });

export default async function ProductDownloads({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [[product], versions] = await Promise.all([downloadProducts(slug), listReleases(slug, new URLSearchParams())]);
  if (!product) notFound();
  const available = versions.filter((release) => release.artifacts.length);
  return <section className="container page-section">
    <Link href="/downloads">下載中心</Link>
    <h1>{product.name}</h1>
    <p className="muted">{product.description}</p>
    {product.installInstructions && <section className="card detail-block"><h2>安裝說明</h2><p>{product.installInstructions}</p></section>}
    {product.systemRequirements && <section className="card detail-block"><h2>系統需求</h2><p>{product.systemRequirements}</p></section>}
    <ol className="release-list">
      {available.map((release, index) => <li key={release.id} className="card detail-block">
        {index === 0 && <p className="eyebrow">最新正式版本</p>}
        <h2>{release.version}</h2>
        {release.publishedAt && <time dateTime={release.publishedAt.toISOString()}>{releaseDate.format(release.publishedAt)}</time>}
        {release.releaseNotes && <p style={{ whiteSpace: "pre-wrap" }}>{release.releaseNotes}</p>}
        <ul>{release.artifacts.map((artifact) => <li key={artifact.id}>
          <a href={artifact.downloadUrl}>{artifact.mimeType === "text/uri-list" ? "開啟官方商店" : `下載 ${artifact.fileName}`}</a>
          <p>{artifact.platform} · {artifact.architecture}{artifact.size > 0 && ` · ${fileSize(artifact.size)}`}</p>
          {artifact.sha256 && <p>SHA-256 <code style={{ overflowWrap: "anywhere" }}>{artifact.sha256}</code></p>}
        </li>)}</ul>
      </li>)}
    </ol>
  </section>;
}
