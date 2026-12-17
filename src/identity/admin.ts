import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { getPool } from "@/platform/db";
import {
  currentAdmin,
  verifyMutation,
  verifyPassword,
  writeAdminAudit,
} from "@/platform/auth";
import { revokeAll, revokeClient, seal } from "./grants";
import { requestReset, event } from "./member";

const callback = z
  .string()
  .max(2048)
  .refine((raw) => {
    try {
      const url = new URL(raw);
      return (
        !/[*#\\\s]/.test(raw) &&
        !url.username &&
        !url.password &&
        url.href === raw &&
        (url.protocol === "https:" ||
          (url.protocol === "http:" &&
            ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
      );
    } catch {
      return false;
    }
  });
const common = {
  password: z.string().min(1).max(128),
  reason: z.string().trim().min(3).max(180),
  confirm: z.literal(true),
};
const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const mutation = z.discriminatedUnion("action", [
  z.object({
    ...common,
    action: z.enum(["suspend", "resume", "reset", "logout"]),
    id: z.uuid(),
  }),
  z.object({
    ...common,
    action: z.literal("revoke"),
    id: z.uuid(),
    session: z.uuid(),
  }),
  z.object({
    ...common,
    action: z.enum(["disable", "rotate"]),
    id: identifier,
  }),
  z.object({
    ...common,
    action: z.enum(["create", "edit"]),
    id: identifier,
    name: z.string().trim().min(1).max(100),
    product: identifier,environment:z.enum(["development","staging","production"]).default("production"),platform:z.string().regex(/^[a-z0-9-]{1,32}$/).default("web"),
    kind: z.enum(["web", "public", "native"]),
    redirects: z.array(callback).min(1).max(12),
    logouts: z.array(callback).max(12),
    scopes: z
      .array(z.enum(["openid", "email", "profile","ku_access"]))
      .min(1)
      .max(3)
      .refine((v) => v.includes("openid") && new Set(v).size === v.length),
  }),
]);
type Action = z.infer<typeof mutation>;
class Conflict extends Error {}

async function apply(input: Action) {
  const db = getPool();
  const { action, id } = input;
  if ("redirects" in input) {
    const { kind, product, name, redirects, logouts, scopes } = input;
    const secret =
      action === "create" && kind === "web"
        ? randomBytes(32).toString("base64url")
        : undefined;
    const values = [id, product, kind, name, redirects, logouts, scopes];
    if (action === "create") {
      await db.query(
        "insert into ku_clients(id,product,kind,name,redirects,logouts,scopes,secret,enabled,environment,platform) values ($1,$2,$3,$4,$5,$6,$7,$8,true,$9,$10)",
        [...values, secret ? seal(secret) : null,input.environment,input.platform],
      );
    } else {
      if (
        !(
          await db.query(
            "update ku_clients set name=$4,redirects=$5,logouts=$6,scopes=$7 where id=$1 and product=$2 and kind=$3 and enabled",
            values,
          )
        ).rowCount
      )
        throw new Conflict();
      await revokeClient(id);
    }
    return { secret };
  }
  if (action === "disable" || action === "rotate") {
    const secret =
      action === "rotate" ? randomBytes(32).toString("base64url") : undefined;
    const result = secret
      ? await db.query(
          "update ku_clients set secret=$2,rotated_at=now() where id=$1 and kind='web' and enabled",
          [id, seal(secret)],
        )
      : await db.query("update ku_clients set enabled=false where id=$1", [id]);
    if (!result.rowCount) throw new Conflict();
    await revokeClient(id);
    return { secret };
  }
  if (action === "suspend" || action === "resume") {
    const suspend = action === "suspend";
    if (
      !(
        await db.query(
          "update members set status=$2 where id=$1 and status=$3 and verified_at is not null",
          [
            id,
            suspend ? "suspended" : "active",
            suspend ? "active" : "suspended",
          ],
        )
      ).rowCount
    )
      throw new Conflict();
  } else if (action === "reset") {
    const member = (
      await db.query(
        "select email from members where id=$1 and status='active'",
        [id],
      )
    ).rows[0];
    if (!member) throw new Conflict();
    await requestReset(member.email);
  } else if (action === "revoke") {
    if (
      !(
        await db.query(
          "update member_sessions set revoked_at=now() where member_id=$1 and id=$2 and revoked_at is null",
          [id, input.session],
        )
      ).rowCount
    )
      throw new Conflict();
  }
  if (action === "logout" || action === "suspend") {
    await db.query(
      "update member_sessions set revoked_at=now() where member_id=$1 and revoked_at is null",
      [id],
    );
    await revokeAll(id);
  }
  await event(id, "admin." + action);
  return {};
}

export async function manageIdentity(request: Request) {
  const requestId = randomUUID();
  const respond = (status: number, error?: string, data?: object) =>
    Response.json(
      { requestId, error, data },
      {
        status,
        headers: {
          "cache-control": "private, no-store",
          "x-request-id": requestId,
        },
      },
    );
  try {
    const actor = await currentAdmin();
    if(actor&&!actor.freshMfa)return respond(403,"請重新登入完成最近 15 分鐘內的多因素驗證。");
    if (!actor) return respond(401, "請重新登入管理平台。");
    if (
      !verifyMutation(request, actor.csrf) ||
      !["owner", "admin"].includes(actor.role)
    )
      return respond(403, "無權執行此操作。");
    if (Number(request.headers.get("content-length")) > 65536)
      return respond(413, "資料過長。");
    const parsed = mutation.safeParse(await request.json().catch(() => null));
    if (!parsed.success)
      return respond(400, "請檢查欄位與網址格式，確認網址完整且無萬用字元。");
    const input = parsed.data;
    const client = ["disable", "rotate", "create", "edit"].includes(
      input.action,
    );
    const audit = (outcome: "success" | "failure") =>
      writeAdminAudit({
        actorId: actor.id,
        action: "identity." + input.action,
        targetType: client ? "client" : "member",
        targetId: input.id,
        summary: input.reason,
        outcome,
        requestId,
      });
    if (client && actor.role !== "owner") {
      await audit("failure");
      return respond(403, "僅限 Owner。");
    }
    const db = getPool();
    // Reserve before scrypt so parallel requests cannot bypass the per-actor budget.
    const reservation = await db.query(
      "insert into login_attempts(key,failures,locked_until,updated_at) values($1,1,now()+interval '15 minutes',now()) on conflict(key) do update set failures=case when login_attempts.locked_until<now() then 1 else login_attempts.failures+1 end,locked_until=case when login_attempts.locked_until<now() then excluded.locked_until else login_attempts.locked_until end,updated_at=now() returning failures",
      ["identity:" + actor.id],
    );
    if (reservation.rows[0].failures > 8)
      return respond(429, "請等待 15 分鐘後再試。");
    const row = (
      await db.query(
        "select password_hash from admins where id=$1 and role=$2 and disabled_at is null",
        [actor.id, actor.role],
      )
    ).rows[0];
    if (!(await verifyPassword(input.password, row?.password_hash))) {
      await audit("failure");
      return respond(403, "管理員密碼錯誤。");
    }
    if ((await currentAdmin())?.role !== actor.role)
      return respond(403, "權限已更動。");
    await db.query("delete from login_attempts where key=$1", [
      "identity:" + actor.id,
    ]);
    try {
      const data = await apply(input);
      await audit("success");
      return respond(200, undefined, data);
    } catch (e) {
      await audit("failure");
      if (e instanceof Conflict || (e as { code?: string }).code === "23505")
        return respond(409, "識別碼已存在或狀態已變更。請重新整理。");
      throw e;
    }
  } catch {
    return respond(503, "操作未能確認，請重新整理並檢查稽核紀錄。");
  }
}
