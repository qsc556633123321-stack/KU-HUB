import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentAdmin } from "@/platform/auth";
import { getPool } from "@/platform/db";
import Controls, { type ClientInfo } from "../identity-controls";

export default async function Apps({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const actor = await currentAdmin();
  if (!actor) redirect("/admin/login");
  if (actor.role !== "owner") notFound();
  const { edit } = await searchParams;
  const { rows } = await getPool().query<
    ClientInfo & { last_used_at?: Date; users: string }
  >(
    "select id,name,product,kind,environment,platform,redirects,logouts,scopes,enabled,last_used_at,(select count(distinct member_id) from ku_grants where client_id=c.id and expires_at>now()) users from ku_clients c order by created_at desc",
  );
  const client = rows.find((c) => c.id === edit);
  if (edit && !client) notFound();
  return (
    <div className="identity-admin">
      <p className="eyebrow">KU ID / OPENID CONNECT</p>
      <h1>應用程式管理</h1>
      <p className="muted">
        每個產品使用獨立的 Client ID。僅授予必要範圍，並登記完整的回呼網址。
      </p>
      <section className="admin-panel">
        <h2>產品接入</h2>
        {rows.length ? (
          <div className="admin-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>應用程式</th>
                  <th>產品</th>
                  <th>類型</th>
                  <th>授權人數</th>
                  <th>最近使用</th>
                  <th>狀態</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link
                        className="text-link"
                        href={
                          "/admin/applications?edit=" +
                          encodeURIComponent(c.id) +
                          "#settings"
                        }
                      >
                        {c.name}
                      </Link>
                      <br />
                      <code>{c.id}</code>
                    </td>
                    <td>{c.product}</td>
                    <td>{c.kind} · {c.platform} · {c.environment}</td>
                    <td>{c.users}</td>
                    <td>
                      {c.last_used_at?.toLocaleString("zh-TW", {
                        timeZone: "Asia/Taipei",
                      }) ?? "尚未使用"}
                    </td>
                    <td>{c.enabled ? "啟用" : "停用"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>尚未加入應用程式。</p>
        )}
        {client && (
          <Link href="/admin/applications" className="text-link">
            新增應用程式
          </Link>
        )}
      </section>
      <section className="admin-panel" id="settings">
        <h2>{client?.name ?? "新增應用程式"}</h2>
        {client && !client.enabled ? (
          <p>
            已永久停用。授權範圍 {client.scopes.join("、")}。登入及登出回呼{" "}
            {[...client.redirects, ...client.logouts].join("、")}
          </p>
        ) : (
          <Controls
            key={client?.id ?? ""}
            csrf={actor.csrf}
            client={client}
            id={client?.id}
          />
        )}
      </section>
    </div>
  );
}

