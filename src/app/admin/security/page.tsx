import { redirect } from "next/navigation";
import { currentAdmin } from "@/platform/auth";
import { getPool } from "@/platform/db";
import Controls from "./controls";
export default async function Security() {
  const actor = await currentAdmin();
  if (!actor) redirect("/admin/login");
  const sessions = await getPool().query(
    "select id,created_at,expires_at from sessions where admin_id=$1 and expires_at>now() order by created_at desc",
    [actor.id],
  );
  const audit = await getPool().query(
    "select action,created_at,outcome from audit_logs where actor_id=$1 and target_type='admin' order by created_at desc limit 30",
    [actor.id],
  );
  return (
    <>
      <h1>管理員安全中心</h1>
      <section className="admin-panel">
        <h2>雙重驗證</h2>
        <p>
          {actor.mfa ? "本次工作階段已完成雙重驗證" : "本角色未強制雙重驗證"}
        </p>
        {actor.mfa && <Controls csrf={actor.csrf} />}
      </section>
      <section className="admin-panel">
        <h2>登入中的工作階段</h2>
        {sessions.rows.map((s) => (
          <article key={s.id}>
            <p>
              {s.id === actor.sessionId ? "目前" : "其他"}工作階段 ·{" "}
              {s.created_at.toLocaleString("zh-TW")} 至{" "}
              {s.expires_at.toLocaleString("zh-TW")}
            </p>
            <Controls csrf={actor.csrf} id={s.id} />
          </article>
        ))}
      </section>
      <section className="admin-panel">
        <h2>最近安全活動</h2>
        {audit.rows.map((a, i) => (
          <p key={i}>
            {a.created_at.toLocaleString("zh-TW")} · {a.action} ·{" "}
            {a.outcome === "success" ? "成功" : "失敗"}
          </p>
        ))}
      </section>
    </>
  );
}
