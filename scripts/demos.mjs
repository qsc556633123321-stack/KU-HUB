import {KuClient} from '../sdk/client.ts'
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import {
  createHmac,randomUUID,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import * as oidc from "openid-client";
import { jwtVerify, createRemoteJWKSet } from "jose";
import { getPool } from "../src/platform/db.ts";
import { seal } from "../src/identity/grants.ts";
import { escapeHtml as esc } from "../src/identity/mail.ts";
const { KU_ORIGIN: site, KU_ISSUER: issuer, KU_MAILBOX: mail } = process.env;
if (
  ![site, issuer, mail].every((s) => /^http:\/\/127\.0\.0\.1:\d+$/.test(s)) ||
  new URL(process.env.DATABASE_URL).hostname !== "127.0.0.1"
)
  throw Error("Local demo only");
const messages = [];
function listen(origin, fn) {
  createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none';style-src 'unsafe-inline';frame-ancestors 'none';base-uri 'none'",
    );
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("Content-Type", "text/html;charset=utf-8");
    if (
      (req.headers.host !== new URL(origin).host && !(req.url==="/fallback"&&req.headers.host==="127.0.0.1:"+new URL(origin).port)) ||
      (req.headers["sec-fetch-site"] === "cross-site" && origin === mail)
    )
      return res.writeHead(403).end();
    try {
      let body = "";
      for await (const bytes of req) {
        body += bytes;
        if (body.length > 16384) throw Error();
      }
      await fn(req, res, new URL(origin + req.url), body);
    } catch (e) {
      if (process.env.QUALITY_DATABASE_URL)
        console.warn("Demo flow", e.name, e.code || "-");
      res
        .writeHead(400)
        .end('請求失效，請返回產品重新登入。 <a href="/">返回</a>');
    }
  }).listen(Number(new URL(origin).port), "127.0.0.1");
}
const html = (title, body) =>
  `<!doctype html><html lang=zh-Hant><meta name=viewport content="width=device-width,initial-scale=1"><title>${title}</title><style>body{background:#0b101b;color:#f4f6ff;font:16px/1.6 system-ui;padding:8vh 6vw;margin:auto;max-width:680px}main{padding:5%;border:1px solid #334567;border-radius:24px;background:#121b2a;overflow-wrap:anywhere}a,b{color:#a6ecdd}input,button{font-size:16px;padding:12px;border:0;border-radius:9px;margin:6px 0;width:100%;box-sizing:border-box}button{background:#97dace;cursor:pointer;font-weight:bold}p{color:#c7d5ee}h1{line-height:1.25}</style><main><b>KU ID　 /　LOCAL TEST</b><h1>${title}</h1>${body}</main></html>`;
listen(mail, (req, res, url, body) => {
  if (req.method === "POST") {
    if (req.headers["x-mail-key"] !== process.env.KU_MAIL_KEY) throw Error();
    messages.unshift(JSON.parse(body));
    messages.splice(100);
    return res.end();
  }
  if (url.pathname === "/messages") {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify(messages));
  }
  res.end(
    html(
      "本機收件箱",
      messages
        .map(
          (m) =>
            "<hr><b>" +
            esc(m.email) +
            "</b><h2>" +
            esc(m.subject) +
            "</h2>" +
            m.html,
        )
        .join("") || "尚未收到郵件",
    ),
  );
});
for (const [index, label] of ["A", "B"].entries()) {
  const origin =
    "http://" +
    label.toLowerCase() +
    ".localhost:" +
    (Number(process.env.KU_PORT) + 1 + index);
  const id = "demo-" + label.toLowerCase(),
    title = "Demo Product " + label;
  const secret = process.env["KU_" + label],
    callback = origin + "/callback";
  await getPool().query(
    "insert into ku_clients(id,name,product,kind,secret,redirects,logouts,scopes) values($1,$2,$1,'web',$3,$4,$5,$6) on conflict do nothing",
    [
      id,
      title,
      seal(secret),
      [callback],
      [origin + "/"],
      ["openid", "profile","ku_access"],
    ],
  );
  await getPool().query("update ku_clients set scopes=array_append(scopes,'ku_access') where id=$1 and not ('ku_access'=any(scopes))",[id])
  const sessions = new Map();
  const db = new DatabaseSync(
    process.env.QUALITY_DATABASE_URL
      ? ":memory:"
      : ".kuhub-preview/" + id + ".sqlite",
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS accounts(name text primary key,salt blob,hash blob); CREATE TABLE IF NOT EXISTS users(subject text primary key,local text unique)",
  );
  const account = (name) =>
    db.prepare("SELECT * FROM accounts WHERE name=?").get(name);
  setInterval(() => {
    for (const [k, v] of sessions) if (v.until < Date.now()) sessions.delete(k);
  }, 60000).unref();
  let config, keys;
  listen(origin, async (req, res, url, body) => {
    if(url.pathname==='/fallback'){
      const mac=prefix=>createHmac('sha256',secret).update(prefix+body).digest('hex')
      if(req.method!=='POST'||req.headers['x-ku-proof']!==mac('check:'))throw Error()
      const q=JSON.parse(body)
      if(q.client!==id||Math.abs(Date.now()-q.at)>5000||!account(q.local)?.hash)throw Error()
      return res.writeHead(204,{'x-ku-proof':mac('verified:')}).end()
    }
    const cookie = req.headers.cookie?.match(/demo=([\w-]+)/)?.[1];
    const session = sessions.get(cookie);
    const set = (data) => {
      const sid = randomUUID();
      sessions.delete(cookie);
      sessions.set(sid, { ...data, until: Date.now() + 600000 });
      res.setHeader(
        "Set-Cookie",
        "demo=" + sid + "; HttpOnly; Path=/; SameSite=Lax; Max-Age=600",
      );
    };
    const redirect = (to) => res.writeHead(303, { Location: String(to) }).end();
    const form = new URLSearchParams(body);
    if (req.method === "POST" && req.headers.origin !== origin) throw Error();
    if (url.pathname === "/login") {
      config = await oidc.discovery(
        new URL(issuer),
        id,
        secret,
        oidc.ClientSecretBasic(secret),
        { execute: [oidc.allowInsecureRequests] },
      );
      keys = createRemoteJWKSet(new URL(config.serverMetadata().jwks_uri));
      const verifier = oidc.randomPKCECodeVerifier(),
        state = oidc.randomState(),
        nonce = oidc.randomNonce();
      set({
        verifier,
        state,
        nonce,
        local: session?.until > Date.now() ? session.local : null,
      });
      return redirect(
        oidc.buildAuthorizationUrl(config, {
          response_type: "code",
          scope: "openid profile ku_access",
          redirect_uri: callback,
          state,
          nonce,
          code_challenge_method: "S256",
          code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        }),
      );
    }
    if (url.pathname === "/callback") {
      if (!session?.state || session.until < Date.now()) throw Error();
      sessions.delete(cookie);
      const tokens = await oidc.authorizationCodeGrant(config, url, {
        pkceCodeVerifier: session.verifier,
        expectedState: session.state,
        expectedNonce: session.nonce,
        idTokenExpected: true,
      });
      const { payload } = await jwtVerify(tokens.id_token, keys, {
        issuer,
        audience: id,
        algorithms: ["RS256"],
      });
      if (payload.nonce !== session.nonce) throw Error();
      db.prepare("INSERT OR IGNORE INTO users VALUES (?,?)").run(
        payload.sub,
        randomUUID(),
      );
      set({
        access: tokens.access_token,
        sub: payload.sub,
        local: session.local,
      });
      return redirect("/");
    }
    if (req.method === "POST" && url.pathname === "/local") {
      const name = form.get("name"),
        pwd = form.get("password");
      if (!/^[a-z0-9_-]{3,24}$/.test(name) || pwd.length < 15) throw Error();
      const salt = account(name)?.salt || randomBytes(16);
      const hash = scryptSync(pwd, salt, 32);
      if (account(name) && !timingSafeEqual(account(name).hash, hash))
        throw Error();
      db.prepare("INSERT OR IGNORE INTO accounts VALUES(?,?,?)").run(
        name,
        salt,
        hash,
      );
      set({ local: name });
      return redirect("/");
    }
    if (req.method === "POST" && url.pathname === "/logout") {
      sessions.delete(cookie);
      return redirect("/");
    }
    if (session?.access && session.until > Date.now()) {
      const profile = await oidc
        .fetchUserInfo(config, session.access, session.sub)
        .catch(() => null);
      if (!profile) {
        sessions.delete(cookie);
        return res
          .writeHead(401)
          .end(html(title, '授權已失效。<a href="/">返回</a>'));
      }
      if (url.pathname === "/link" && req.method === "POST" && session.local) {
        const r = await fetch(site + "/api/connections", {
          method: "POST",
          headers: {
            authorization: "Bearer " + session.access,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            client: id,
            secret,
            local: session.local,
            fallback: !!account(session.local),
          }),
        });
        if (!r.ok) throw Error();
        return redirect(site + "/account/connections");
      }
      const r = await fetch(site + "/api/connections", {
        method: "POST",
        headers: {
          authorization: "Bearer " + session.access,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ client: id, secret, action: "resolve" }),
      });
      if (!r.ok) throw Error();
      const { local } = await r.json();
      const items=await new KuClient(site,id,"1.0.0",session.access).features()
      const productId =
        local ||
        db.prepare("SELECT local FROM users WHERE subject=?").get(session.sub)
          .local;
      return res.end(
        html(
          title,
          "<h2>歡迎，" +
            esc(profile.name) +
            "</h2><p>已透過 KU ID 登入 · @" +
            esc(profile.preferred_username) +
            "</p><p>產品帳號 " +
            esc(productId) + "</p>"+items.map(f=>"<p>"+esc(f.name)+(f.allowed?" · 可用":" · 可升級")+"</p>").join("")+"<p>" +
            "</p>" +
            (session.local && !local
              ? "<form method=post action=/link><button>連結既有產品帳號</button></form>"
              : "") +
            '<form method=post action=/logout><button>登出此產品</button></form><a href="' +
            site +
            '/account/authorized-apps">管理授權</a>',
        ),
      );
    }
    res.end(
      html(
        title,
        (session?.local
          ? "<p>已驗證產品帳號 " + esc(session.local) + "</p>"
          : "") +
          '<a href=/login>使用 KU ID 登入 →</a><hr><details><summary>建立或驗證既有測試帳號</summary><form method=post action=/local><input name=name required placeholder="產品代號，3 到 24 個小寫英數字"><input name=password type=password required minlength=15 placeholder="獨立測試密碼，至少 15 字"><button>驗證產品帳號</button></form></details>',
      ),
    );
  });
}
