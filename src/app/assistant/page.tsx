import { getAssistantIntegration } from "@/core/assistant";

export default function Assistant() {
  const integration = getAssistantIntegration();
  return <section className="container page-section">
    <p className="eyebrow">KU AI WORKSPACE</p><h1>KU AI 智慧助理</h1>
    <p className="muted">從 DiscordAutoBot 演進的社群與工作助理。</p>
    <section className="card detail-block"><h2>對話</h2><p role="status">{integration.message}</p>
      <label className="field">訊息<textarea className="input" rows={3} disabled placeholder="連線後開放" /></label>
      <button className="button" disabled>傳送</button>
    </section>
    <div className="card-grid">
      <section className="card detail-block"><h2>能力</h2><ul>{integration.capabilities.map((item) => <li key={item.id}>{item.label} · 尚未接入</li>)}</ul></section>
      <section className="card detail-block"><h2>任務</h2><p>接入已授權的任務服務後，可在此追蹤任務。</p></section>
      <section className="card detail-block"><h2>工作台設定</h2><ul><li>記憶管理 · 預留</li><li>模型與額度管理 · 預留</li><li>跨平台連線 · 預留</li></ul></section>
    </div>
  </section>;
}
