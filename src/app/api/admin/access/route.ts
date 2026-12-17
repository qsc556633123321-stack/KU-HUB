import { z } from "zod";
import { admin } from "@/access/engine";
import {
  currentAdmin,
  verifyMutation,
  verifyPassword,
  writeAdminAudit,
} from "@/platform/auth";
import { getPool } from "@/platform/db";

const reply = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private,no-store",
      "X-Request-ID": crypto.randomUUID(),
    },
  });
const deny = () =>
  reply(
    { error: "需要 Owner 權限、有效密碼與最近 15 分鐘內的多因素驗證。" },
    403,
  );
export async function GET() {
  const a = await currentAdmin();
  if (a?.role !== "owner") return deny();
  const db = getPool();
  const result = await admin("list", {}, a.id);
  const members = await db.query(
    "select id,username from members where status='active' order by username",
  );
  const releases = await db.query(
    "select r.id,r.project_id,r.version,r.channel,p.feature,p.program from releases r left join access_releases p on p.release_id=r.id where r.deleted_at is null",
  );
  const clients = await db.query(
    "select id,product,environment,platform from ku_clients where enabled",
  );
  return reply({
    data: {
      ...result,
      members: members.rows,
      releases: releases.rows,
      clients: clients.rows,
    },
  });
}
export async function POST(req: Request) {
  const a = await currentAdmin();
  if (a?.role !== "owner" || !verifyMutation(req, a.csrf) || !a.freshMfa)
    return deny();
  const input = z
    .object({
      action: z
        .string()
        .regex(/^[a-z]+$/)
        .max(30),
      confirm: z.literal(true),
      reason: z.string().trim().min(3).max(300),
      password: z.string().max(128),
      data: z.record(z.string(), z.unknown()),
    })
    .safeParse(await req.json().catch(() => null));
  if (!input.success) return reply({ error: "確認操作並填寫完整理由。" }, 400);
  const { action, reason, password, data } = input.data;
  const db = getPool();
  const log = (outcome: "success" | "failure") =>
    writeAdminAudit({
      actorId: a.id,
      action: "access." + action,
      targetType: "product",
      targetId: /^[a-z0-9_-]{1,100}$/i.test(String(data.product))
        ? String(data.product)
        : "unknown",
      summary: reason,
      outcome,
      requestId: crypto.randomUUID(),
    });
  try {
    const {
      rows: [budget],
    } = await db.query(
      "insert into member_limits values($1,1,now()+interval '10 minutes') on conflict(bucket) do update set attempts=case when member_limits.until_at<now() then 1 else member_limits.attempts+1 end,until_at=case when member_limits.until_at<now() then excluded.until_at else member_limits.until_at end returning attempts",
      ["owner:" + a.id],
    );
    if (budget.attempts > 8) return reply({ error: "請稍後重試。" }, 429);
    const {
      rows: [owner],
    } = await db.query(
      "select password_hash from admins where id=$1 and role='owner' and disabled_at is null",
      [a.id],
    );
    if (
      !owner ||
      !(await verifyPassword(password, owner.password_hash)) ||
      !(await currentAdmin())?.freshMfa
    ) {
      await log("failure");
      return deny();
    }
    await db.query("delete from member_limits where bucket=$1", [
      "owner:" + a.id,
    ]);
    let result: unknown;
    if (action === "product") {
      const d = z
        .object({
          product: z.string().regex(/^[\w-]{1,100}$/),
          name: z.string().trim().min(1).max(100),
          enabled: z.boolean(),
        })
        .parse(data);
      result = (
        await db.query(
          "insert into ku_products(id,name,enabled) values($1,$2,$3) on conflict(id) do update set name=$2,enabled=$3,updated_at=now() returning id",
          [d.product, d.name, d.enabled],
        )
      ).rows[0];
      if (!d.enabled)
        await db.query(
          "delete from ku_grants where client_id in (select id from ku_clients where product=$1)",
          [d.product],
        );
    } else if (action === "release") {
      const d = z
        .object({
          id: z.uuid(),
          product: z.string(),
          private: z.boolean(),
          feature: z.string().optional(),
          program: z.string().optional(),
        })
        .parse(data);
      const q = d.private
        ? await db.query(
            `insert into access_releases(release_id,product,feature,program) select id,project_id,$3,$4 from releases r where id=$1 and project_id=$2 and ($4::uuid is null or exists(select 1 from access_programs b where b.id=$4 and b.channel=r.channel::text)) and not exists(select 1 from artifacts where release_id=$1 and external_url is not null) on conflict(release_id) do update set feature=$3,program=$4,updated_at=now()`,
            [d.id, d.product, d.feature || null, d.program || null],
          )
        : await db.query(
            "delete from access_releases where release_id=$1 and product=$2",
            [d.id, d.product],
          );
      if (!q.rowCount) throw Error();
      result = { id: d.id };
    } else result = await admin(action, { ...data, reason }, a.id);
    await log("success");
    return reply({ data: result });
  } catch {
    await log("failure").catch(() => {});
    return reply(
      { error: "操作無法確認。請重新整理，檢查資料、產品範圍與時間。" },
      409,
    );
  }
}
