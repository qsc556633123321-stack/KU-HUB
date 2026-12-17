import { current, memberToken } from "@/identity/member";
import { digest, open } from "@/identity/grants";
import { getPool } from "@/platform/db";
import { features, executeFeature, dashboard, mutate } from "./engine";
import { privateFiles } from "./releases";
import { z } from "zod";

export type Identity = {
  id: string;
  subject: string;
  client?: string;
  product?: string;
  platform?: string;
  environment?: string;
};
export async function identify(req: Request): Promise<Identity | null> {
  const authorization = req.headers.get("authorization");
  if (!authorization) return current(memberToken(req.headers.get("cookie")));
  const key = digest(
    authorization.match(/^Bearer ([\w-]{20,512})$/)?.[1] || "",
  );
  const {
    rows: [g],
  } = await getPool().query(
    `select m.id,m.subject,c.id as client,c.product,c.platform,c.environment,o.data
 from ku_objects o join ku_grants g on o.grant_key=g.id join members m on m.id=g.member_id join ku_clients c on c.id=g.client_id
 join ku_products k on c.product=k.id where o.model='AccessToken' and o.key=$1 and o.consumed is null and o.client_id=c.id and o.subject=m.subject::text and o.expires_at>now() and g.expires_at>now() and m.status='active' and c.enabled and k.enabled`,
    [key],
  );
  if (!g || g.environment !== (process.env.KU_ENVIRONMENT || "production"))
    return null;
  const token = JSON.parse(open(g.data, "AccessToken" + key));
  if (!token.scope?.split(" ").includes("ku_access")) return null;
  return {
    id: g.id,
    subject: g.subject,
    client: g.client,
    platform: g.platform,
    environment: g.environment,
    product: g.product,
  };
}
export async function context(req: Request, u: Identity, product: string) {
  if (u.product && u.product !== product) throw Error("DENIED");
  const c = u.client
    ? u
    : (
        await getPool().query(
          "select id as client,environment,platform from ku_clients where product=$1 and enabled and platform='web' and environment=$2 order by id limit 1",
          [product, process.env.KU_ENVIRONMENT || "production"],
        )
      ).rows[0];
  return {
    client: c?.client,
    platform: c?.platform,
    environment: c?.environment,
    version: req.headers.get("x-ku-version"),
    device: req.headers.get("x-ku-device"),
    nonce: req.headers.get("x-ku-nonce"),
    signature: req.headers.get("x-ku-signature"),
  };
}
export function response(data: unknown, status = 200) {
  const requestId = crypto.randomUUID();
  return Response.json(
    status === 200 ? { data, requestId } : { error: data, requestId },
    {
      status,
      headers: {
        "X-Request-ID": requestId,
        "Cache-Control": "private,no-store",
      },
    },
  );
}
const routes: Record<string, string> = {
  "licenses/redeem": "redeem",
  "invitations/redeem": "redeem",
  "devices/register": "register",
  "devices/challenge": "challenge",
  "devices/rename": "rename",
  "devices/revoke": "revoke",
  "devices/logout": "logout",
  "subscriptions/trial": "trial",
  "beta/apply": "apply",
  "beta/feedback": "feedback",
};
async function execute(req: Request, u: Identity, p: string, key: string) {
  const op = z
    .uuid()
    .parse(req.headers.get("idempotency-key") || crypto.randomUUID());
  const result = await executeFeature(
    u.id,
    p,
    key,
    await context(req, u, p),
    op,
  );
  return result ? response(result) : response("無法使用此功能。", 403);
}
export async function accessRequest(req: Request, path: string[]) {
  try {
    if (
      req.method === "POST" &&
      !Object.hasOwn(routes, path.join("/")) &&
      !(path.length === 3 && path[0] === "products" && path[2] === "execute")
    )
      return response("不支援此方法。", 405);
    const u = await identify(req);
    if (!u) return response("請重新登入或取得產品授權。", 401);
    const [root, id, action] = path;
    if (req.method === "GET" && root === "me" && path.length <= 2) {
      if (!id) return response({ sub: u.subject });
      if (id === "downloads") return response(await privateFiles(req, u));
      const all = await dashboard(u.id, u.product);
      if (id === "center" && !u.client) return response(all);
      if (id === "entitlements")
        return response(
          all.subscriptions.filter((r) =>
            ["trialing", "active"].includes(r.status),
          ),
        );
      if (
        [
          "products",
          "licenses",
          "subscriptions",
          "devices",
          "beta",
          "plans",
        ].includes(id)
      )
        return response(all[id as keyof typeof all]);
    }
    if (root === "products" && path.length === 3 && req.method === "GET") {
      if (u.product && id !== u.product) return response("無法使用。", 403);
      const list = await features(u.id, id, await context(req, u, id));
      return response(
        action === "access"
          ? {
              product: id,
              features: list.filter((f) => f.allowed).map((f) => f.key),
            }
          : list,
      );
    }
    if (req.method === "POST") {
      if (!u.client && req.headers.get("origin") !== process.env.KU_ORIGIN)
        return response("拒絕跨站操作。", 403);
      if (
        !req.headers.get("content-type")?.startsWith("application/json") ||
        Number(req.headers.get("content-length")) > 16384
      )
        return response("請求格式錯誤。", 400);
      const data = z.record(z.string(), z.unknown()).parse(await req.json());
      if (root === "products" && action === "execute" && path.length === 3)
        return await execute(
          req,
          u,
          id,
          z.string().min(1).max(120).parse(data.key),
        );
      const op = routes[path.join("/")];
      if (op) {
        if (u.client && op === "register" && data.platform !== u.platform)
          return response("平台不符。", 403);
        const {
          rows: [r],
        } = await getPool().query(
          "insert into member_limits values($1,1,now()+interval '1 minute') on conflict(bucket) do update set attempts=case when member_limits.until_at<now() then 1 else member_limits.attempts+1 end,until_at=case when member_limits.until_at<now() then excluded.until_at else member_limits.until_at end returning attempts",
          ["op:" + op + ":" + u.id],
        );
        if (r.attempts > 30) return response("請稍後重試。", 429);
        if (op === "logout" && !u.client) {
          const result = await mutate(u.id, "revoke", data);
          await getPool().query(
            "delete from ku_grants where member_id=$1 and client_id in (select id from ku_clients where product=$2)",
            [u.id, data.product],
          );
          return response(result);
        }
        return response(await mutate(u.id, op, data, u.product));
      }
    }
    return response("找不到資源。", 404);
  } catch (e) {
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return response("請檢查欄位。", 400);
    if (e instanceof Error && e.message === "LIMIT")
      return response("已達使用上限。", 429);
    return response("無法完成操作，請檢查資格或重新整理。", 403);
  }
}
