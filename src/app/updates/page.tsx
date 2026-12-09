import Link from "next/link";
import { catalog } from "@/core/catalog";

export default function Updates() {
  const updates = catalog.getUpdates();
  return <section className="container page-section"><p className="eyebrow">RELEASE NOTES</p><h1>開發動態</h1>
    <p className="muted">公開版本、產品里程碑與目錄更新。</p>
    {updates.length ? <ol className="release-list">{updates.map((entry) => <li className="card detail-block" key={`${entry.projectId}-${entry.date}-${entry.version}-${entry.description}`}>
      <p className="eyebrow">{entry.kind === "announcement" ? "開發公告" : entry.kind === "release" ? "版本里程碑" : "目錄更新"}</p><time dateTime={entry.date}>{entry.date}</time>
      <h2><Link href={`/projects/${entry.projectId}`}>{entry.projectName}</Link>{entry.version && ` · ${entry.version}`}</h2><p>{entry.description}</p>
    </li>)}</ol> : <p className="empty-state">目前沒有公開更新。</p>}
  </section>;
}
