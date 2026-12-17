import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentAdmin } from "@/platform/auth";
import { getPool } from "@/platform/db";
import Controls from "../identity-controls";

const labels: Record<string, string> = {
  pending: "待驗證",
  active: "正常",
  locked: "鎖定",
  suspended: "暫停",
  pending_delete: "待刪除",
  deleted: "已匿名化",
};
const time = (date?: Date) =>
  date?.toLocaleString("zh-TW", { timeZone: "Asia/Taipei" }) ?? "尚無紀錄";
const fields =
  "id,username,email,display_name,status,verified_at,created_at,last_login_at,mfa_secret is not null as mfa";

export default async function Users({
  searchParams,
}: {
  searchParams: Promise<{
    edit?: string;
    q?: string;
    status?: string;
    page?: string;
  }>;
}) {
  const actor = await currentAdmin();
  if (!actor) redirect("/admin/login");
  if (!["admin", "owner"].includes(actor.role)) notFound();
  const params = await searchParams;
  const db = getPool();
  if (params.edit) {
    const id = String(params.edit);
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) notFound();
    const member = (
      await db.query("select " + fields + " from members where id=$1", [id])
    ).rows[0];
    if (!member) notFound();
    const { rows: sessions } = await db.query(
      "select id,agent,last_used_at from member_sessions where member_id=$1 and expires_at>now() and revoked_at is null and last_used_at > now()-interval '12 hours' order by last_used_at desc",
      [id],
    );
    const { rows: events } = await db.query(
      "select action,created_at from member_events where member_id=$1 order by created_at desc limit 30",
      [id],
    );
    const { rows: links } = await db.query(
      "select product,created_at from ku_links where member_id=$1",
      [id],
    );
    return (
      <div className="identity-admin">
        <Link className="text-link" href="/admin/users">
          ← 全部會員
        </Link>
        <h1>{member.display_name}</h1>{actor.role==="owner"&&<Link href={"/admin/access?member="+id}>查看產品權限 →</Link>}
        <p>
          @{member.username} · {labels[member.status]} · {member.email}
        </p>
        <p>
          {member.verified_at ? "信箱已驗證" : "信箱未驗證"} ・ MFA{" "}
          {member.mfa ? "已啟用" : "未啟用"}
        </p>
        <p>
          註冊 {time(member.created_at)}　最後登入 {time(member.last_login_at)}
        </p>
        <section className="admin-panel">
          <h2>已綁定產品</h2>
          {links.length
            ? links.map((l) => (
                <p key={l.product}>
                  {l.product} · {time(l.created_at)}
                </p>
              ))
            : "尚未綁定"}
        </section>
        <section className="admin-panel">
          <h2>工作階段</h2>
          {sessions.length
            ? sessions.map((s) => (
                <details key={s.id}>
                  <summary>
                    {time(s.last_used_at)} ・ {s.agent}
                  </summary>
                  <Controls csrf={actor.csrf} id={id} session={s.id} />
                </details>
              ))
            : "沒有使用中的工作階段"}
        </section>
        {member.status !== "deleted" && (
          <section className="admin-panel">
            <h2>帳號管理</h2>
            <p>暫停或登出所有裝置會一併撤銷產品授權。</p>
            <Controls
              key={member.status}
              csrf={actor.csrf}
              id={id}
              status={member.status}
            />
          </section>
        )}
        <section className="admin-panel">
          <h2>最近 30 筆安全事件</h2>
          {events.length
            ? events.map((e, i) => (
                <p key={i}>
                  {time(e.created_at)} ・ {e.action}
                </p>
              ))
            : "尚無紀錄"}
        </section>
      </div>
    );
  }
  const q = String(params.q ?? "")
    .trim()
    .slice(0, 100);
  const status = String(params.status ?? "");
  const page = Math.max(
    1,
    Math.min(1000000, Math.floor(Number(params.page) || 1)),
  );
  const { rows } = await db.query(
    "select " +
      fields +
      " from members where ($1='' or strpos(lower(username||' '||email||' '||display_name),lower($1))>0) and ($2='' or status=$2) order by created_at desc,id limit 21 offset $3",
    [q, status, (page - 1) * 20],
  );
  const stats = (
    await db.query(`select count(*) "會員總數",count(verified_at) "信箱已驗證",count(*)-count(verified_at) "信箱未驗證",
 count(*) filter(where created_at>now()-interval '30 days') "新增會員",count(*) filter(where last_login_at>now()-interval '30 days') "活躍會員",
 count(*) filter(where status='suspended') "已暫停",count(mfa_secret) "已啟用 MFA",(select count(*) from ku_links) "產品綁定數" from members where status<>'deleted'`)
  ).rows[0];
  const href = (n: number) =>
    "/admin/users?" + new URLSearchParams({ q, status, page: String(n) });
  return (
    <div className="identity-admin">
      <p className="eyebrow">KU ID / DIRECTORY</p>
      <h1>會員管理</h1>
      <p className="muted">
        全站統計排除已匿名化帳號。新增與活躍分別計算近 30 日註冊或登入的會員。
      </p>
      <div className="admin-stats">
        {Object.keys(stats).map((k) => (
          <article key={k} className="card">
            {k}
            <strong>{stats[k]}</strong>
          </article>
        ))}
      </div>
      <section className="admin-panel">
        <form className="admin-filter">
          <label>
            搜尋會員
            <input
              name="q"
              placeholder="KU ID、名稱或信箱"
              defaultValue={q}
              maxLength={100}
            />
          </label>
          <label>
            狀態
            <select name="status" defaultValue={status}>
              <option value="">全部</option>
              {Object.entries(labels).map(([key, v]) => (
                <option value={key} key={key}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <button className="admin-primary">搜尋</button>
        </form>
        {rows.length ? (
          <div className="admin-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>會員</th>
                  <th>狀態</th>
                  <th>安全設定</th>
                  <th>最後登入</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 20).map((m) => (
                  <tr key={m.id}>
                    <td>
                      <Link
                        className="text-link"
                        href={"/admin/users?edit=" + m.id}
                      >
                        @{m.username}
                      </Link>
                      <br />
                      <span className="muted">{m.email}</span>
                    </td>
                    <td>{labels[m.status]}</td>
                    <td>
                      {m.verified_at ? "已驗證" : "未驗證"}
                      {m.mfa ? " · MFA" : ""}
                    </td>
                    <td>{time(m.last_login_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>沒有符合條件的會員。</p>
        )}
        <nav className="admin-actions">
          {page > 1 && <Link href={href(page - 1)}>上一頁</Link>}第 {page} 頁
          {rows.length > 20 && <Link href={href(page + 1)}>下一頁</Link>}
        </nav>
      </section>
    </div>
  );
}

