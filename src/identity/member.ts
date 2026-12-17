import {
  argon2,
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { Secret, TOTP } from "otpauth";
import QR from "qrcode";
import sharp from "sharp";
import { passwordIssue } from "./password-policy";
import { z } from "zod";
import { getPool } from "../platform/db";
import { notify } from "./mail";
import { revokeAll, seal, open } from "./grants";
import type { PoolClient } from "pg";

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const random = () => randomBytes(32).toString("base64url");
const origin = () => new URL(process.env.KU_ORIGIN!).origin;
const denied = "帳號、密碼或驗證碼有誤，請確認信箱已驗證。";
const expired = "連結失效或已使用，請重新申請。";
const email = z
  .email()
  .max(254)
  .transform((x) => x.toLowerCase());
const username = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{3,30}$/)
  .transform((x) => x.toLowerCase());
const display = z.string().trim().min(1).max(60);
class Failure extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
async function transaction<T>(fn: (db: PoolClient) => Promise<T>) {
  const c = await getPool().connect();
  try {
    await c.query("begin");
    const result = await fn(c);
    await c.query("commit");
    return result;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
async function limit(key: string, max = 6) {
  const result = await getPool().query(
    `insert into member_limits values ($1,1,now()+interval '10 minutes')
 on conflict(bucket) do update set attempts=case when member_limits.until_at<now() then 1 else member_limits.attempts+1 end,
 until_at=case when member_limits.until_at<now() then excluded.until_at else member_limits.until_at end returning attempts`,
    [hash(key)],
  );
  if (result.rows[0].attempts > max)
    throw new Failure("操作過於頻繁，請於 10 分鐘後再試。", 429);
}
async function derive(
  password: string,
  salt = randomBytes(16).toString("hex"),
) {
  const digest = await new Promise<Buffer>((resolve, reject) =>
    argon2(
      "argon2id",
      {
        message: password,
        nonce: Buffer.from(salt, "hex"),
        memory: 32768,
        passes: 3,
        parallelism: 1,
        tagLength: 32,
      },
      (err, out) => (err ? reject(err) : resolve(out)),
    ),
  );
  return "a1:" + salt + ":" + digest.toString("hex");
}
function newHash(password: unknown, confirm: unknown) {
  const value = z.string().max(128).parse(password);
  const issue = passwordIssue(value);
  if (issue) throw new Failure(issue);
  if (value !== confirm) throw new Failure("兩次密碼不一致。");
  return derive(value);
}
async function matches(password: string, stored?: string) {
  const test = await derive(password, stored?.split(":")[1]);
  return (
    !!stored &&
    stored.length === test.length &&
    timingSafeEqual(Buffer.from(test), Buffer.from(stored))
  );
}
function counter(secret: string, id: string, token: string) {
  const totp = new TOTP({ secret: open(secret, id) });
  const timestamp = Date.now();
  const delta = totp.validate({ token, window: 1, timestamp });
  return delta === null ? -1 : Math.floor(timestamp / 30000) + delta;
}
export async function event(id: string, action: string) {
  await getPool().query(
    "insert into member_events(member_id,action) values ($1,$2)",
    [id, action],
  );
}
async function alert(id: string, address: string, action: string) {
  await event(id, action);
  await notify(
    address,
    "KU ID ｜" + action,
    action + "。若非本人操作，請立即檢查帳號安全及登入工作階段。",
  ).catch(() => event(id, "安全通知寄送失敗"));
}
const live =
  "revoked_at is null and expires_at>now() and last_used_at>now()-interval '12 hours'";
async function lookup(token: string) {
  if (!token) return null;
  return (
    (
      await getPool().query(
        `update member_sessions s set last_used_at=now() from members m
 where s.token_hash=$1 and s.member_id=m.id and ${live} and m.status in ('active','pending_delete') and (delete_at is null or delete_at>now())
 returning m.id,m.username,m.email,m.display_name as "displayName",m.status,m.verified_at as "verifiedAt",m.mfa_secret is not null as mfa,m.avatar,m.language,m.timezone,m.created_at as "createdAt",m.last_login_at as "lastLoginAt",s.id as sid,m.subject,m.delete_at as "deleteAt"`,
        [hash(token)],
      )
    ).rows[0] ?? null
  );
}
export async function current(token: string) {
  const row = await lookup(token);
  if (!row || row.status !== "active") return null;
  const { id, username, email, displayName, subject } = row;
  return { id, username, email, displayName, subject } as Record<
    "id" | "username" | "email" | "displayName" | "subject",
    string
  >;
}
async function check(
  id: string,
  password: string,
  code?: string,
  login = false,
) {
  await limit("reauth:" + id, 10);
  const {
    rows: [m],
  } = await getPool().query(
    "select * from members where id=$1 and status in ('active','pending_delete') and (delete_at is null or delete_at>now())",
    [id],
  );
  if (!(await matches(password, m?.password_hash)) || !m) return null;
  if (m.mfa_secret) {
    if (!code && login) return { challenge: true, m };
    if (!code) return null;
    const n = counter(m.mfa_secret, id, code);
    if (
      !(
        await getPool().query(
          `update members set last_counter=greatest(last_counter,$2::bigint), recovery=array_remove(recovery,$3)
 where id=$1 and mfa_secret=$4 and ($2::bigint>last_counter or $3=any(recovery))`,
          [id, n, hash(code), m.mfa_secret],
        )
      ).rowCount
    )
      return null;
  }
  await getPool().query("delete from member_limits where bucket=$1", [
    hash("reauth:" + id),
  ]);
  return { challenge: false, m };
}
export async function reauth(id: string, password: string, code?: string) {
  return !!(await check(id, password, code));
}
async function send(
  id: string,
  address: string,
  purpose: "verify" | "email" | "reset",
  expected: string,
) {
  const token = random();
  const result = await getPool().query(
    `insert into member_challenges select id,$2,$3,$4,now()+interval '20 minutes' from members where id=$1 and email=$5
 on conflict(member_id,purpose) do update set token_hash=excluded.token_hash,email=excluded.email,expires_at=excluded.expires_at`,
    [id, purpose, hash(token), address, expected],
  );
  if (!result.rowCount) return;
  const page = purpose === "reset" ? "reset" : "verify";
  await notify(
    address,
    purpose === "reset" ? "重設 KU ID 密碼" : "驗證 KU ID 電子郵件",
    "請在 20 分鐘內完成操作。若非本人申請，請忽略這封信。",
    origin() + "/account/" + page + "#token=" + token,
  );
}
export async function requestReset(address: string) {
  const m = (
    await getPool().query(
      "select id from members where email=$1 and status in ('active','pending_delete')",
      [address],
    )
  ).rows[0];
  if (m) await send(m.id, address, "reset", address);
}
async function consume(token: string, passwordHash?: string) {
  const result = await transaction(async (c) => {
    const {
      rows: [m],
    } = await c.query(
      `select m.id,m.email,m.status,ch.email as target,ch.purpose from members m join member_challenges ch on m.id=ch.member_id where ch.token_hash=$1 and ch.expires_at>now() for update`,
      [hash(token)],
    );
    if (
      !m ||
      (m.purpose === "reset") !== !!passwordHash ||
      (m.purpose === "verify"
        ? m.status !== "pending"
        : !["active", "pending_delete"].includes(m.status))
    )
      throw new Failure(expired);
    await c.query("delete from member_challenges where member_id=$1", [m.id]);
    if (passwordHash)
      await c.query(
        "update members set password_hash=$1, setup_secret=null where id=$2",
        [passwordHash, m.id],
      );
    else
      await c.query(
        "update members set verified_at=now(),email=$1,status=case when status='pending' then 'active' else status end where id=$2",
        [m.target, m.id],
      );
    await c.query(
      "update member_sessions set revoked_at=now() where member_id=$1 and revoked_at is null",
      [m.id],
    );
    return m;
  });
  await revokeAll(result.id);
  await alert(
    result.id,
    result.email,
    passwordHash
      ? "已重設密碼"
      : result.purpose === "verify"
        ? "已完成信箱驗證"
        : "電子郵件已變更",
  );
}
function response(body: object, status = 200, cookie?: string) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Request-ID": randomUUID(),
      ...(cookie ? { "Set-Cookie": cookie } : {}),
    },
  });
}
const cookieName = () =>
  origin().startsWith("https:") ? "__Host-ku_session" : "ku_session";
export function memberToken(raw?: string | null) {
  const prefix = cookieName() + "=";
  return (
    raw
      ?.split(";")
      .map((v) => v.trim())
      .find((v) => v.startsWith(prefix))
      ?.slice(prefix.length) || ""
  );
}
const cookie = (token = "", persist = false) =>
  cookieName() +
  "=" +
  token +
  "; Path=/; HttpOnly; SameSite=Lax" +
  (origin().startsWith("https:") ? "; Secure" : "") +
  (!token ? "; Max-Age=0" : persist ? "; Max-Age=2592000" : "");
const session = (req: Request) =>
  lookup(memberToken(req.headers.get("cookie")));
const success = (extra = {}, value?: string) =>
  response({ ok: true, ...extra }, 200, value);
function failure(error: unknown) {
  if (error instanceof Failure)
    return response({ error: error.message }, error.status);
  if (error instanceof z.ZodError || error instanceof SyntaxError)
    return response({ error: "請檢查輸入格式、密碼長度及必要欄位。" }, 400);
  if (error instanceof Error && "code" in error && error.code === "23505")
    return response({ error: "資料已被使用。" }, 409);
  return response({ error: "服務暫時無法使用，請稍後再試。" }, 503);
}
const missing = new Failure("請重新登入。", 401);
export async function GET(req: Request) {
  try {
    const user = await session(req);
    if (!user) throw missing;
    const sessions = await getPool().query(
      `select id,agent,created_at as "createdAt",last_used_at as "lastUsedAt",id=$2 as current from member_sessions where member_id=$1 and ${live} order by last_used_at desc`,
      [user.id, user.sid],
    );
    const events = await getPool().query(
      'select action,created_at as "createdAt" from member_events where member_id=$1 order by created_at desc limit 100',
      [user.id],
    );
    return response({ user, sessions: sessions.rows, events: events.rows });
  } catch (e) {
    return failure(e);
  }
}
async function avatar(input: string) {
  if (!input) return "";
  if (
    !/^data:image\/(png|jpeg|webp);base64,/.test(input) ||
    input.length > 700000
  )
    throw new Failure("圖片格式或大小不符。");
  try {
    const img = sharp(Buffer.from(input.split(",")[1], "base64"), {
      limitInputPixels: 8_000_000,
    });
    if (!["jpeg", "png", "webp"].includes((await img.metadata()).format))
      throw new Error();
    return (
      "data:image/webp;base64," +
      (await img.rotate().resize(256, 256).webp().toBuffer()).toString("base64")
    );
  } catch {
    throw new Failure("無法讀取頭像。");
  }
}
async function run(req: Request) {
  if (
    req.headers.get("origin") !== origin() ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    throw new Failure("請從 KU ID 網站操作。", 403);
  if (Number(req.headers.get("content-length")) > 750000)
    throw new Failure("請縮小檔案。", 413);
  const a = new URL(req.url).searchParams.get("action");
  const b = z.record(z.string(), z.unknown()).parse(await req.json());
  const password = z
    .string()
    .max(128)
    .parse(b.password ?? "");
  const code = z
    .string()
    .max(100)
    .parse(b.code ?? "");
  if (a === "register" || a === "forgot" || a === "resend") {
    const address = email.parse(b.email);
    await limit("mail", 150);
    await limit("mail:" + address, 5);
    if (a === "register") {
      if (b.terms !== true || b.privacy !== true)
        throw new Failure("請同意條款及隱私政策。");
      const name = username.parse(b.username);
      const label = display.parse(b.displayName);
      const digest = await newHash(password, b.confirm);
      const m = (
        await getPool().query(
          "insert into members(username,email,display_name,password_hash) values($1,$2,$3,$4) on conflict do nothing returning id",
          [name, address, label, digest],
        )
      ).rows[0];
      if (m) {
        await event(m.id, "申請註冊");
        await send(m.id, address, "verify", address);
      }
    } else if (a === "forgot") await requestReset(address);
    else {
      const m = (
        await getPool().query(
          "select id from members where email=$1 and status='pending'",
          [address],
        )
      ).rows[0];
      if (m) await send(m.id, address, "verify", address);
    }
    return success();
  }
  if (a === "verify" || a === "reset") {
    const token = z.string().length(43).parse(b.token);
    await limit("consume", 180);
    await consume(
      token,
      a === "reset" ? await newHash(password, b.confirm) : undefined,
    );
    return success();
  }
  if (a === "login") {
    const name = z
      .string()
      .trim()
      .min(1)
      .max(254)
      .parse(b.identifier)
      .toLowerCase();
    await limit("login", 400);
    await limit("login:" + name, 10);
    const id = (
      await getPool().query(
        "select id from members where username=$1 or email=$1",
        [name],
      )
    ).rows[0]?.id;
    if (!id) {
      await matches(password);
      throw new Failure(denied, 401);
    }
    const verified = await check(id, password, code, true);
    if (!verified) {
      await event(id, "登入失敗");
      throw new Failure(denied, 401);
    }
    if (verified.challenge) return success({ mfaRequired: true });
    const m = verified.m;
    const token = random();
    const remember = b.remember === true;
    await transaction(async (c) => {
      if (
        !(
          await c.query(
            "update members set last_login_at=now() where id=$1 and status=$2 and password_hash=$3 and mfa_secret is not distinct from $4",
            [id, m.status, m.password_hash, m.mfa_secret],
          )
        ).rowCount
      )
        throw missing;
      await c.query(
        "update member_sessions set revoked_at=now() where member_id=$1 and token_hash=$2",
        [id, hash(memberToken(req.headers.get("cookie")))],
      );
      await c.query(
        "insert into member_sessions(member_id,token_hash,agent,expires_at) values($1,$2,$3,now()+$4::interval)",
        [
          id,
          hash(token),
          req.headers.get("user-agent")?.slice(0, 240) ?? "",
          remember ? "30 days" : "1 day",
        ],
      );
    });
    await getPool().query("delete from member_limits where bucket=$1", [
      hash("login:" + name),
    ]);
    await alert(id, m.email, "新的登入");
    return success({ firstLogin: !m.last_login_at }, cookie(token, remember));
  }
  const u = await session(req);
  if (!u) throw missing;
  const id = u.id;
  if (["logout", "logoutAll", "others", "revoke"].includes(a ?? "")) {
    const sid = a === "revoke" ? z.uuid().parse(b.id) : u.sid;
    const result = await getPool().query(
      `update member_sessions set revoked_at=now() where member_id=$1 and revoked_at is null and ($3 or id ${a === "others" ? "<>" : "="} $2)`,
      [id, sid, a === "logoutAll"],
    );
    if (a === "revoke" && !result.rowCount) throw missing;
    if (a === "logoutAll") await revokeAll(id);
    await event(id, "撤銷工作階段 " + a);
    return success({}, a === "others" || sid !== u.sid ? undefined : cookie());
  }
  if (u.status === "pending_delete" && a !== "cancel")
    throw new Failure("請先取消刪除申請。", 403);
  if (a === "profile") {
    const timezone = z.string().max(60).parse(b.timezone);
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
    } catch {
      throw new Failure("無效時區。");
    }
    await getPool().query(
      "update members set username=$2,display_name=$3,language=$4,timezone=$5,avatar=$6 where id=$1 and status='active'",
      [
        id,
        username.parse(b.username ?? u.username),
        display.parse(b.displayName),
        z.enum(["zh-TW", "en", "ja"]).parse(b.language),
        timezone,
        b.avatar === undefined
          ? u.avatar
          : await avatar(z.string().parse(b.avatar)),
      ],
    );
    await event(id, "更新個人資料");
    return success();
  }
  const verified = await check(id, password, code);
  if (!verified) {
    await event(id, "重新驗證失敗");
    throw new Failure(denied, 401);
  }
  const m = verified.m;
  if (a === "email") {
    const address = email.parse(b.email);
    await limit("mail:" + address, 5);
    await send(id, address, "email", u.email);
    await alert(id, u.email, "已申請變更電子郵件");
    return success();
  }
  const labels = {
    password: "已變更密碼",
    setup: "設定驗證器",
    enable: "已啟用雙因素驗證",
    disable: "已關閉雙因素驗證",
    regenerate: "已更新復原碼",
    delete: "申請刪除帳號",
    cancel: "已取消刪除",
    deactivate: "已停用帳號",
  };
  if (!a || !Object.hasOwn(labels, a)) throw new Failure("不支援的操作。");
  const revoke = [
    "enable",
    "disable",
    "password",
    "deactivate",
    "delete",
  ].includes(a);
  const extra = await transaction(async (c) => {
    const locked = (
      await c.query(
        `select *,setup_until>now() valid from members where id=$1 and status=$2 and password_hash=$3 and mfa_secret is not distinct from $4 for update`,
        [id, m.status, m.password_hash, m.mfa_secret],
      )
    ).rows[0];
    if (!locked) throw missing;
    if (a === "setup" && !u.mfa) {
      const secret = new Secret({ size: 20 });
      await c.query(
        "update members set setup_secret=$2,setup_until=now()+interval '10 minutes' where id=$1",
        [id, seal(secret.base32, id)],
      );
      return {
        qr: await QR.toDataURL(
          new TOTP({ issuer: "KU ID", label: u.username, secret }).toString(),
        ),
      };
    }
    let codes: string[] | undefined;
    if ((a === "enable" && !u.mfa) || (a === "regenerate" && u.mfa)) {
      if (a === "enable") {
        const n =
          locked.valid && locked.setup_secret
            ? counter(locked.setup_secret, id, code)
            : -1;
        if (n < 0) throw new Failure("設定已過期或驗證碼錯誤。");
        await c.query(
          "update members set mfa_secret=setup_secret,setup_secret=null,last_counter=$2 where id=$1",
          [id, n],
        );
      }
      codes = Array.from({ length: 8 }, () => randomBytes(12).toString("hex"));
      await c.query("update members set recovery=$2 where id=$1", [
        id,
        codes.map(hash),
      ]);
    } else if (a === "disable" && u.mfa)
      await c.query(
        "update members set recovery='{}',mfa_secret=null,setup_secret=null where id=$1",
        [id],
      );
    else if (a === "password")
      await c.query(
        "update members set password_hash=$2,setup_secret=null where id=$1",
        [id, await newHash(b.newPassword, b.confirm)],
      );
    else if (a === "delete")
      await c.query(
        "update members set status='pending_delete',delete_at=now()+interval '30 days' where id=$1",
        [id],
      );
    else if (a === "cancel" && m.status === "pending_delete")
      await c.query(
        "update members set status='active',delete_at=null where id=$1",
        [id],
      );
    else if (a === "deactivate")
      await c.query("update members set status='suspended' where id=$1", [id]);
    else throw new Failure("無法執行此操作。");
    if (revoke) {
      await c.query("delete from member_challenges where member_id=$1", [id]);
      await c.query(
        "update member_sessions set revoked_at=now() where member_id=$1 and revoked_at is null and ($2::uuid is null or id<>$2)",
        [id, a === "delete" ? u.sid : null],
      );
    }
    return { codes };
  });
  if (revoke) await revokeAll(id);
  await alert(id, u.email, labels[a as keyof typeof labels]);
  return success(extra, revoke && a !== "delete" ? cookie() : undefined);
}
export async function POST(req: Request) {
  try {
    return await run(req);
  } catch (e) {
    return failure(e);
  }
}
/** Operator job. Preserve immutable subject and audit references, never touch product databases. */
export async function retireMembers() {
  return transaction(async (db) => {
    await db.query("delete from member_limits where until_at<now()");
    await db.query("delete from member_challenges where expires_at<now()");
    await db.query(
      "delete from member_sessions where coalesce(revoked_at,expires_at)<now()-interval '30 days'",
    );
    const { rows } = await db.query(
      "select id from members where status='pending_delete' and delete_at<=now() for update skip locked",
    );
    for (const { id } of rows) {
      await db.query("delete from member_sessions where member_id=$1", [id]);
      await db.query("delete from member_challenges where member_id=$1", [id]);
      await db.query("delete from access_devices where member_id=$1",[id])
      await db.query("delete from access_proofs where member_id=$1",[id])
      await db.query("update access_applications set feedback=null where member_id=$1",[id])
      await db.query("delete from ku_links where member_id=$1", [id]);
      await db.query("delete from ku_grants where member_id=$1", [id]);
      await db.query(
        "delete from ku_objects where subject=(select subject::text from members where id=$1)",
        [id],
      );
      await db.query(
        "update members set username='deleted-'||id,email=id||'@deleted.invalid',display_name='已刪除',avatar='',password_hash='',verified_at=null,mfa_secret=null,setup_secret=null,recovery='{}',language='zh-TW',timezone='UTC',status='deleted' where id=$1",
        [id],
      );
      await db.query(
        "insert into member_events(member_id,action) values($1,'帳號已匿名化')",
        [id],
      );
    }
    return rows.length;
  });
}
