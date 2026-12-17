import { currentAdmin, writeAdminAudit } from "@/platform/auth";
import { getPool } from "@/platform/db";
import { notFound, redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { z } from "zod";
async function retry(form: FormData) {
  "use server";
  const actor = await currentAdmin();
  if (
    actor?.role !== "owner" ||
    actor.csrf !== form.get("csrf") ||
    !form.get("confirm")
  )
    notFound();
  const id = z.uuid().parse(form.get("id"));
  const reason = z.string().trim().min(3).max(120).parse(form.get("reason"));
  const db = getPool();
  const result = await db.query(
    "update ku_mail set status='pending',attempts=0,next_at=now() where id=$1 and status='failed' and expires_at>now() and (challenge is null or exists(select 1 from member_challenges where token_hash=ku_mail.challenge and expires_at>now()))",
    [id],
  );
  await writeAdminAudit({
    actorId: actor.id,
    action: "mail.retry",
    targetType: "mail",
    targetId: id,
    summary: reason,
    outcome: result.rowCount ? "success" : "failure",
    requestId: randomUUID(),
  });
  redirect("/admin/mail?result=" + (result.rowCount ? "queued" : "expired"));
}
export default async function Mail({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  const actor = await currentAdmin();
  if (actor?.role !== "owner") notFound();
  const { rows } = await getPool().query(
    "select id,status,created_at,attempts,sent_at,next_at,failure from ku_mail order by created_at desc limit 100",
  );
  const { result } = await searchParams;
  return (
    <div className="identity-admin">
      <p className="eyebrow">KU ID / DELIVERY</p>
      <h1>郵件傳送</h1>
      <p>最近 100 筆投遞作業，失敗後會自動重試。過期連結請由會員重新申請。</p>
      {result && (
        <p role="status">
          {result === "queued" ? "已重新排程。" : "郵件已過期或狀態已變更。"}
        </p>
      )}
      {!rows.length && <p>目前尚無郵件。</p>}
      {rows.map((r) => (
        <section className="admin-panel" key={r.id}>
          <strong>
            {r.status} · {r.attempts} 次
          </strong>
          <p>
            {r.created_at.toISOString()} · {r.id.slice(0, 8)}
          </p>
          {r.status === "failed" && (
            <form action={retry}>
              <input type="hidden" name="csrf" value={actor.csrf} />
              <input type="hidden" name="id" value={r.id} />
              <label>
                重送理由
                <input name="reason" required minLength={3} maxLength={120} />
              </label>
              <label>
                <input type="checkbox" name="confirm" required />
                確認重送
              </label>
              <button className="button button-primary">重新排程</button>
            </form>
          )}
        </section>
      ))}
    </div>
  );
}
