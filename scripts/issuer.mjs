import { maintain } from "../src/identity/maintenance.ts";
import { closeDb } from "../src/platform/db.ts";
import { createServer } from "node:http";
import { AsyncLocalStorage } from "node:async_hooks";
import Provider from "oidc-provider";
import { getPool } from "../src/platform/db.ts";
import { seal, open, digest } from "../src/identity/grants.ts";
import { current, event, memberToken } from "../src/identity/member.ts";
import { escapeHtml as esc } from "../src/identity/mail.ts";
const issuer = process.env.KU_ISSUER,
  site = process.env.KU_ORIGIN;
const requests = new AsyncLocalStorage();
const sql = (s, ...args) => getPool().query(s, args);
async function one(s, ...args) {
  return (await sql(s, ...args)).rows[0];
}
class Adapter {
  constructor(model) {
    this.model = model;
  }
  async upsert(id, p, ttl) {
    const key = digest(id),
      expiry = new Date(Date.now() + 1000 * (ttl || 3600));
    if (this.model === "Session") p.binding = digest(requests.getStore() || "");
    if (this.model === "Grant") {
      await sql(
        `insert into ku_grants(id,member_id,client_id,scope,expires_at) select $1,id,$2,$3,$4 from members where subject=$5 and status='active' on conflict(id) do update set scope=$3,expires_at=$4`,
        key,
        p.clientId,
        p.openid?.scope || "openid",
        expiry,
        p.accountId,
      );
    }
    await sql(
      `insert into ku_objects(model,key,uid,grant_key,subject,client_id,data,expires_at) values($1,$2,$3,$4,$5,$6,$7,$8)
 on conflict(model,key) do update set data=$7,expires_at=$8,subject=$5,uid=$3`,
      this.model,
      key,
      p.uid,
      this.model === "Grant" ? key : p.grantId ? digest(p.grantId) : null,
      p.accountId,
      p.clientId,
      seal(JSON.stringify(p), this.model + key),
      expiry,
    );
    if (this.model === "AccessToken") {
      await sql(
        "update ku_clients set last_used_at=now() where id=$1",
        p.clientId,
      );
      await sql(
        "update ku_links set last_used_at=now() where product=(select product from ku_clients where id=$1) and member_id=(select id from members where subject=$2)",
        p.clientId,
        p.accountId,
      );
    }
  }
  async find(id) {
    if (this.model === "Client") {
      const c = await one(
        "select c.* from ku_clients c join ku_products p on p.id=c.product where c.id=$1 and c.enabled and p.enabled and c.environment=$2",id,process.env.KU_ENVIRONMENT||"production",
      );
      if (!c) return;
      return {
        client_id: id,
        client_name: c.name,
        redirect_uris: c.redirects,
        post_logout_redirect_uris: c.logouts,
        scope: c.scopes.join(" "),
        application_type: c.kind === "native" ? "native" : "web",
        response_types: ["code"],
        grant_types: ["authorization_code"],
        token_endpoint_auth_method: c.secret ? "client_secret_basic" : "none",
        ...(c.secret ? { client_secret: open(c.secret) } : {}),
      };
    }
    return this.read("key", digest(id));
  }
  async read(column, v) {
    const r = await one(
      `select * from ku_objects o where model=$1 and ${column}=$2 and expires_at>now() and (grant_key is null or exists(select 1 from ku_grants g join members m on g.member_id=m.id join ku_clients c on c.id=g.client_id join ku_products product on product.id=c.product where product.enabled and g.id=o.grant_key and g.expires_at>now() and m.status='active' and c.enabled))`,
      this.model,
      v,
    );
    if (!r) return;
    const p = JSON.parse(open(r.data, this.model + r.key));
    if (
      column === "key" &&
      this.model === "Session" &&
      requests.getStore() !== undefined &&
      p.binding !== digest(requests.getStore())
    )
      return;
    if (r.consumed) p.consumed = Number(r.consumed);
    return p;
  }
  findByUid(uid) {
    return this.read("uid", uid);
  }
  async consume(id) {
    const result = await sql(
      "update ku_objects set consumed=floor(extract(epoch from now())) where model=$1 and key=$2 and consumed is null",
      this.model,
      digest(id),
    );
    if (!result.rowCount) throw Error("Consumed");
  }
  async destroy(id) {
    await sql(
      "delete from ku_objects where model=$1 and key=$2",
      this.model,
      digest(id),
    );
    if (this.model === "Grant") await this.revokeByGrantId(id);
  }
  async revokeByGrantId(id) {
    await sql("delete from ku_grants where id=$1", digest(id));
  }
}
const secure = issuer.startsWith("https://");
if (
  new URL(site).protocol !== new URL(issuer).protocol ||
  new URL(site).hostname !== new URL(issuer).hostname ||
  (!secure && new URL(issuer).hostname !== "127.0.0.1")
)
  throw Error("Identity host mismatch");
const op = new Provider(issuer, {
  adapter: Adapter,
  jwks: JSON.parse(process.env.KU_JWKS),
  cookies: {
    keys: process.env.KU_COOKIE_KEYS.split(","),
    long: { secure, sameSite: "lax" },
    short: { secure, sameSite: "lax" },
  },
  pkce: { required: () => true },
  responseTypes: ["code"],
  clientAuthMethods: ["client_secret_basic", "none"],
  features: {
    pushedAuthorizationRequests: { enabled: false },
    devInteractions: { enabled: false },
    revocation: { enabled: true },
  },
  allowOmittingSingleRegisteredRedirectUri: false,
  issueRefreshToken: () => false,
  ttl: {
    AccessToken: 600,
    AuthorizationCode: 60,
    Grant: 86400 * 14,
    Session: 3600,
    Interaction: 600,
    IdToken: 600,
  },
  scopes:["openid","profile","email","ku_access"],
  claims: {
    openid: ["sub"],
    profile: ["name", "preferred_username"],
    email: ["email", "email_verified"],
  },
  interactions: { url: (_ctx, i) => "/interaction/" + i.uid },
  async findAccount(ctx, sub) {
    const m = await one(
      "select * from members where subject=$1 and status='active'",
      sub,
    );
    if (!m) return;
    return {
      accountId: sub,
      claims: async () => ({
        sub,
        name: m.display_name,
        preferred_username: m.username,
        email: m.email,
        email_verified: !!m.verified_at,
      }),
    };
  },
});

op.proxy = secure;
op.on("server_error", () => console.warn("KU ID protocol request failed"));
op.use(async (ctx, next) => {
  if (/^\/auth\/?$/i.test(ctx.path)) {
    const q = ctx.query;
    const client = await one(
      "select c.* from ku_clients c join ku_products p on p.id=c.product where c.id=$1 and c.enabled and p.enabled and c.environment=$2",q.client_id || "",process.env.KU_ENVIRONMENT||"production",
    );
    if (
      ctx.method !== "GET" ||
      Object.values(q).some((v) => typeof v !== "string") ||
      !client ||
      !client.redirects.includes(q.redirect_uri) ||
      !q.state ||
      !q.nonce ||
      q.code_challenge_method !== "S256" ||
      !q.code_challenge ||
      !q.scope?.split(" ").includes("openid") ||
      q.request_uri ||
      q.request ||
      q.max_age ||
      q.prompt === "login" ||
      !q.scope?.split(" ").every((s) => client.scopes.includes(s))
    ) {
      ctx.status = 400;
      ctx.body = { error: "invalid_request" };
      return;
    }
  }
  await next();
});
const callback = op.callback();
async function handle(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "DENY");
  const url = new URL(req.url, issuer);
  if (req.headers.host !== new URL(issuer).host || url.origin !== issuer) {
    res.writeHead(400).end();
    return;
  }
  if (url.pathname === "/favicon.ico") {
    res.setHeader("Content-Type", "image/svg+xml");
    res.end(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#5744ae"/><path fill="none" stroke="white" stroke-width="3" d="M8 7v18m10-18-9 9 9 9m6-12v12m0-18v3"/></svg>',
    );
    return;
  }
  if (url.pathname === "/ready") {
    await sql("select 1");
    res.end("ok");
    return;
  }
  if (!url.pathname.startsWith("/interaction/")) return callback(req, res);
  const i = await op.interactionDetails(req, res);
  if (url.pathname !== "/interaction/" + i.uid) throw Error();
  const user = await current(requests.getStore());
  if (!user) {
    res
      .writeHead(303, {
        Location:
          site +
          "/account/login?returnTo=" +
          encodeURIComponent(issuer + url.pathname),
      })
      .end();
    return;
  }
  const { subject } = await one(
    "select subject from members where id=$1 and status='active'",
    user.id,
  );
  if (i.prompt.name === "login")
    return op.interactionFinished(
      req,
      res,
      { login: { accountId: subject } },
      { mergeWithLastSubmission: false },
    );
  if (i.prompt.name !== "consent" || subject !== i.session.accountId)
    throw Error();
  const client = await one(
    "select c.* from ku_clients c join ku_products p on p.id=c.product where c.id=$1 and c.enabled and p.enabled and c.environment=$2",i.params.client_id,process.env.KU_ENVIRONMENT||"production",
  );
  if (req.method === "GET") {
    res.setHeader("Content-Type", "text/html;charset=utf-8");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none';style-src 'unsafe-inline';form-action 'self' " +
        new URL(i.params.redirect_uri).origin +
        ";frame-ancestors 'none'",
    );
    res.end(
      `<!doctype html><html lang="zh-Hant"><meta name=viewport content="width=device-width,initial-scale=1"><title>授權應用程式 · KU ID</title><style>body{background:radial-gradient(ellipse at top,#202342,#090b13 68%);color:#f6f6ff;min-height:95vh;display:grid;place-items:center;font:16px/1.7 system-ui}main{width:min(80vw,420px);padding:5vw 4vw;border:1px solid #34374b;border-radius:24px;background:#131521;overflow-wrap:anywhere}b{color:#bbc1ff;letter-spacing:.1em}h1{font-size:26px}li{padding:12px;border-bottom:1px solid #35354b}p{color:#c2c6d6}button{border:0;padding:14px 24px;border-radius:12px;background:#bac1ff;font-weight:bold;font-size:16px;cursor:pointer}button+button{background:none;color:white}</style><main><b>◈ KU ID</b><h1>允許 ${esc(client.name)} 存取你的帳號？</h1><p>目前使用 @${esc(user.username)} 登入</p><ul>${i.params.scope
        .split(" ")
        .map(
          (s) =>
            "<li>" +
            {
              openid: "辨識你的 KU ID",ku_access:"管理此產品的授權、裝置與測試資格",
              email: "讀取電子郵件及驗證狀態",
              profile: "讀取顯示名稱與使用者名稱",
            }[s] +
            "</li>",
        )
        .join(
          "",
        )}</ul><p>你可以隨時在帳號中心撤銷授權。</p><form method=post><button name=answer value=yes>允許授權</button><button name=answer value=no>取消</button></form></main></html>`,
    );
    return;
  }
  if (req.method !== "POST" || req.headers.origin !== issuer) throw Error();
  let body = "";
  for await (const part of req) {
    body += part;
    if (body.length > 128) throw Error();
  }
  if (body !== "answer=yes")
    return op.interactionFinished(
      req,
      res,
      { error: "access_denied" },
      { mergeWithLastSubmission: false },
    );
  const grant = i.grantId
    ? await op.Grant.find(i.grantId)
    : new op.Grant({ accountId: subject, clientId: client.id });
  grant.addOIDCScope(i.params.scope);
  const grantId = await grant.save();
  await event(user.id, "consent · " + client.id);
  return op.interactionFinished(
    req,
    res,
    { consent: { grantId } },
    { mergeWithLastSubmission: true },
  );
}
const server = createServer((req, res) => {
  const token = memberToken(req.headers.cookie);
  requests.run(token, async () => {
    try {
      if (req.url.startsWith("/auth") && !(await current(token)))
        requests.enterWith("");
      await handle(req, res);
    } catch (e) {
      if (process.env.QUALITY_DATABASE_URL)
        console.warn("Demo flow", e.name, e.code || "-");
      if (!res.headersSent)
        res.writeHead(400, { "Content-Type": "text/plain;charset=utf-8" });
      res.end("授權已失效，請返回產品重試。");
    }
  });
}).listen(
  Number(process.env.KU_PORT || 32201),
  secure && process.env.KU_INTERNAL_BIND === "container"
    ? "0.0.0.0"
    : "127.0.0.1",
);

let work;
const timer = setInterval(() => {
  if (work) return;
  work = maintain()
    .catch(() => console.warn("KU maintenance failed"))
    .finally(() => {
      work = null;
    });
}, 30000);
timer.unref();
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    clearInterval(timer);
    server.close(async () => {
      await work;
      await closeDb();
    });
  });
