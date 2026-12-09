import { getStatuses } from "@/core/status";

export const dynamic = "force-dynamic";

const labels: Record<string, string> = {
  operational: "正常運作", degraded: "部分異常", unavailable: "無法使用",
  maintenance: "維護中", unknown: "狀態未知", "not-configured": "尚未設定",
};

export default async function StatusPage() {
  const statuses = await getStatuses();
  return <section className="container page-section">
    <p className="eyebrow">SERVICE STATUS</p><h1>服務狀態中心</h1>
    <p className="muted">此頁顯示最近一次公開端點探測結果。網站回應與健康端點僅反映各自的檢查範圍。</p>
    <div className="card-grid">{statuses.map((service) => <article className="card detail-block" key={service.id}>
      <p className="eyebrow">{service.mode === "http" ? "公開網站" : service.mode === "health" ? "健康端點" : "未設定監控"}</p>
      <h2>{service.name}</h2><span className="pill">{labels[service.state]}</span>
      {service.checkedAt && <p className="muted">最近檢查 <time dateTime={service.checkedAt}>{new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", dateStyle: "medium", timeStyle: "long" }).format(new Date(service.checkedAt))}</time></p>}
    </article>)}</div>
  </section>;
}
