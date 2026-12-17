import {verifyFallback} from '@/identity/unlink'
import { NextRequest, NextResponse } from "next/server";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getPool } from "@/platform/db";
import { current, reauth, event, memberToken } from "@/identity/member";
import { open, digest } from "@/identity/grants";
import { notify } from "@/identity/mail";
function reply(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "X-Request-ID": randomUUID() },
  });
}
const denied = () => reply({ error: "請重新登入或驗證身分" }, 403);
const conflict = () =>
  reply(
    { error: "授權或邀請已失效、帳號已連結，或產品未確認其他登入方式。" },
    409,
  );
const query = (s: string, args: unknown[]) =>
  getPool()
    .query(s, args)
    .then((r) => r.rows);
async function list(req: NextRequest) {
  const u = await current(memberToken(req.headers.get("cookie")));
  if (!u) return denied();
  const [links, grants, pending] = await Promise.all([
    query(
      "select id,product,local_id,created_at,last_used_at from ku_links where member_id=$1",
      [u.id],
    ),
    query(
      "select g.id,c.name,g.scope,g.created_at from ku_grants g join ku_clients c on g.client_id=c.id where g.member_id=$1 and g.expires_at>now() and c.enabled",
      [u.id],
    ),
    query(
      "select id,product,local_id from ku_pending where member_id=$1 and expires_at>now()",
      [u.id],
    ),
  ]);
  return reply({ links, grants, pending });
}
const auth = z.object({
  client: z.string().max(100),
  secret: z.string().min(20).max(512),
});
const offer = auth.extend({
  local: z.string().trim().min(1).max(120),
  fallback: z.boolean(),
});
async function challenge(req: NextRequest, data: unknown) {
  const parsed = offer
    .or(auth.extend({ action: z.literal("resolve") }))
    .safeParse(data);
  if (!parsed.success) return denied();
  const { client, secret } = parsed.data;
  const [row] = await query(
    `select c.secret,c.product,c.environment,g.member_id,g.id from ku_objects o join ku_grants g on o.grant_key=g.id join ku_clients c on c.id=g.client_id join members m on m.id=g.member_id join ku_products k on k.id=c.product and k.enabled where c.enabled and c.kind='web' and c.id=$1 and o.model='AccessToken' and o.key=$2 and o.expires_at>now() and g.expires_at>now() and m.status='active'`,
    [
      client,
      digest(
        req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1] || "",
      ),
    ],
  );
  if (
    !row || row.environment!==(process.env.KU_ENVIRONMENT||"production") ||
    !timingSafeEqual(
      Buffer.from(digest(secret)),
      Buffer.from(digest(open(row.secret))),
    )
  )
    return denied();
  if ("action" in parsed.data) {
    const [link] = await query(
      "select local_id from ku_links where member_id=$1 and product=$2",
      [row.member_id, row.product],
    );
    return reply({ local: link?.local_id ?? null });
  }
  if(!Object.hasOwn(JSON.parse(process.env.KU_RECOVERY_ENDPOINTS||"{}"),client))return denied()
  const { local, fallback } = parsed.data;
  await query(
    `insert into ku_pending(member_id,product,local_id,grant_id,fallback) values($1,$2,$3,$4,$5) on conflict(member_id,product) do update set id=gen_random_uuid(),local_id=$3,grant_id=$4,fallback=$5,expires_at=now()+interval '5 minutes'`,
    [row.member_id, row.product, local, row.id, fallback],
  );
  return reply({ ok: true }, 201);
}
async function mutate(req: NextRequest) {
  if (
    !req.headers.get("content-type")?.startsWith("application/json") ||
    Number(req.headers.get("content-length")) > 4096
  )
    return denied();
  const data = await req.json().catch(() => null);
  if (req.headers.get("authorization")) return challenge(req, data);
  if (req.headers.get("origin") !== process.env.KU_ORIGIN) return denied();
  const u = await current(memberToken(req.headers.get("cookie")));
  const parsed = z
    .object({
      action: z.enum(["confirm", "cancel", "unlink", "revoke"]),
      id: z.string().max(100),
      password: z.string().max(512).optional(),
      code: z.string().optional(),
    })
    .safeParse(data);
  if (!u || !parsed.success) return denied();
  const { action, id, password, code } = parsed.data;
  if (action !== "cancel" && !(await reauth(u.id, password || "", code)))
    return denied();
  if (action !== "revoke" && !z.uuid().safeParse(id).success) return conflict();
  if(action==="unlink"&&!await verifyFallback(u.id,id))return conflict()
  const sql = {
    confirm: `with offer as (delete from ku_pending where id=$1 and member_id=$2 and expires_at>now() returning *) insert into ku_links(member_id,product,local_id,fallback,last_used_at,verified_client) select o.member_id,o.product,o.local_id,o.fallback,now(),g.client_id from offer o join ku_grants g on g.id=o.grant_id and g.expires_at>now() join ku_clients c on c.id=g.client_id and c.enabled and c.environment=$3 join ku_products k on k.id=c.product and k.enabled on conflict do nothing returning product`,
    cancel:
      "delete from ku_pending where id=$1 and member_id=$2 returning product",
    unlink:
      "delete from ku_links where id=$1 and member_id=$2 and fallback returning product",
    revoke:
      "delete from ku_grants where client_id=(select client_id from ku_grants where id=$1 and member_id=$2) and member_id=$2 returning client_id as product",
  };
  const [changed] = await query(sql[action],action==="confirm"?[id,u.id,process.env.KU_ENVIRONMENT||"production"]:[id, u.id]);
  if (!changed) return conflict();
  await event(u.id, "product." + action + " · " + changed.product);
  await notify(u.email, "產品授權異動", changed.product + " · " + action).catch(
    () => {},
  );
  return reply({ ok: true });
}

const unavailable = () =>
  reply({ error: "無法確認操作結果，請重新整理。" }, 503);
export async function GET(req: NextRequest) {
  return list(req).catch(unavailable);
}
export async function POST(req: NextRequest) {
  return mutate(req).catch(unavailable);
}
