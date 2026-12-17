import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { z } from "zod";
import semver from "semver";
import type { PoolClient } from "pg";
import { getPool } from "../platform/db";

type Data = Record<string, unknown>;
const str = z.string().trim().min(1).max(120);
const key = str.regex(/^[a-zA-Z0-9_.-]+$/);
const id = z.uuid();
const dates = {
  starts: z.coerce.date().optional(),
  ends: z.coerce.date().nullish(),
};
const platform = key.toLowerCase();
const version = str.refine((v) => !!semver.valid(v));
const platforms = z.array(platform).max(32).default([]);
const amount = z.coerce.number().int().positive().max(100000);
const windowSql = (a: string) =>
  `(${a}.starts<=now() and (${a}.ends is null or now()<${a}.ends))`;
const live = (a: string) =>
  `(${a}.status in ('active','trialing') and ${windowSql(a)})`;
const grants = `from access_subscriptions s left join access_plans p on p.id=s.plan left join access_licenses l on l.id=s.license where s.member_id=$1 and s.product=$2 and ${live("s")} and (s.license is null or ${live("l")})`;
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const random = () => randomBytes(24).toString("base64url");
function fail(code = "ACCESS_DENIED"): never {
  throw Error(code);
}
async function atomic<T>(fn: (db: PoolClient) => Promise<T>) {
  const db = await getPool().connect();
  try {
    await db.query("BEGIN");
    const r = await fn(db);
    await db.query("COMMIT");
    return r;
  } catch (e) {
    await db.query("ROLLBACK");
    if (e instanceof z.ZodError) fail("INVALID_INPUT");
    if (e instanceof Error && /^[A-Z_]+$/.test(e.message)) throw e;
    if ((e as { code?: string }).code?.startsWith("23")) fail("CONFLICT");
    fail("ACCESS_UNAVAILABLE");
  } finally {
    db.release();
  }
}
async function row(db: PoolClient, q: string, v: unknown[]) {
  return (await db.query(q, v)).rows[0] ?? fail("CONFLICT");
}
async function audit(
  db: PoolClient,
  product: string,
  actor: string,
  source: string,
  action: string,
  reason: string,
  target?: string,
) {
  await db.query(
    "insert into access_audits(product,actor,source,action,reason,target) values($1,$2,$3,$4,$5,$6)",
    [product, actor, source, action, reason, target],
  );
}
async function lock(db: PoolClient, p: string) {
  await db.query("select pg_advisory_xact_lock(421,hashtext($1))", [p]);
  await row(
    db,
    "select id from ku_products where id=$1 and enabled for share",
    [p],
  );
}
async function currentPlan(db: PoolClient, p: string, plan: string) {
  return row(
    db,
    "select * from access_plans a where product=$1 and id=$2 and available and not exists(select 1 from access_plans b where b.product=a.product and b.key=a.key and b.version>a.version)",
    [p, plan],
  );
}
const safeLicense =
  "id,product,kind,status,plan,program,member_id,mask,max_uses,uses,days,activated_at,starts,ends,created_at,updated_at,revoked_at,revoke_reason";
const safeDevice =
  "id,member_id,product,name,platform,version,status,created_at,last_used_at,revoked_at,revoke_reason";
export async function admin(action: string, data: Data, actorId: string) {
  return atomic(async (db) => {
    if (action === "list") {
      const all = async (q: string) => (await db.query(q)).rows;
      return {
        products: await all("select id,name,enabled from ku_products"),
        features: await all("select * from access_features"),
        plans: await all(
          "select p.*,array(select feature from access_plan_features where plan=p.id) as features from access_plans p order by created_at desc",
        ),
        subscriptions: await all(
          "select s.*,p.name from access_subscriptions s left join access_plans p on p.id=s.plan order by s.created_at desc",
        ),
        licenses: await all(
          "select " +
            safeLicense +
            " from access_licenses order by created_at desc",
        ),
        devices: await all("select " + safeDevice + " from access_devices"),
        programs: await all("select * from access_programs"),
        applications: await all("select * from access_applications"),
        audits: await all(
          "select * from access_audits order by created_at desc limit 200",
        ),
      };
    }
    const p = key.parse(data.product);
    if (action === "explain") {
      const result = await decisions(
        db,
        id.parse(data.member),
        p,
        data,
        key.parse(data.key),
        true,
      );
      return result[0] ?? { allowed: false, reason: "UNAVAILABLE" };
    }
    const reason = z.string().trim().min(1).max(300).parse(data.reason);
    await lock(db, p);
    const done = async (r: Record<string, unknown>) => {
      await audit(db, p, actorId, "admin", action, reason, String(r.id ?? ""));
      return r;
    };
    if (action === "feature") {
      const a = z
        .object({
          key,
          name: str,
          description: z.string().max(800).default(""),
          category: str.default("general"),
          development: z.enum(["ready", "building"]),
          testing: z.enum(["passed", "pending"]),
          deployment: z.enum(["live", "offline"]),
          publication: z.enum(["public", "private"]),
          mode: z.enum([
            "off",
            "developer",
            "internal",
            "members",
            "beta",
            "plan",
            "public",
          ]),
          members: z.array(id).max(500).default([]),
          devices: z.array(id).max(500).default([]),
          groups: z.array(key).max(100).default([]),
          platforms,
          environment: key.optional(),
          minVersion: version.optional(),
          program: id.optional(),
          rollout: z.coerce.number().int().min(0).max(100).default(100),
          emergency: z.boolean().default(false),
          upgrade: z.boolean().default(false),
          ...dates,
        })
        .parse(data);
      if (a.mode === "beta" && !a.program) fail("INVALID_INPUT");
      const columns =
        "product,key,name,description,category,development,testing,deployment,publication,mode,members,devices,groups,platforms,environment,min_version,program,rollout,emergency,upgrade,starts,ends";
      const update = columns
        .split(",")
        .slice(2)
        .map((c) => c + "=excluded." + c)
        .join(",");
      return done(
        await row(
          db,
          `insert into access_features(${columns}) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,coalesce($21,now()),$22) on conflict(product,key) do update set ${update},updated_at=now() returning id`,
          [
            p,
            a.key,
            a.name,
            a.description,
            a.category,
            a.development,
            a.testing,
            a.deployment,
            a.publication,
            a.mode,
            a.members,
            a.devices,
            a.groups,
            a.platforms,
            a.environment,
            a.minVersion,
            a.program,
            a.rollout,
            a.emergency,
            a.upgrade,
            a.starts,
            a.ends,
          ],
        ),
      );
    }
    if (action === "plan") {
      const a = z
        .object({
          key,
          name: str,
          features: z.array(key).max(500),
          period: z.enum(["monthly", "yearly", "lifetime", "custom"]),
          price: z.coerce.number().nonnegative().optional(),
          currency: z
            .string()
            .regex(/^[A-Z]{3}$/)
            .optional(),
          deviceLimit: z.coerce.number().int().min(0).max(10000).default(0),
          quota: z.coerce.number().int().nonnegative().optional(),
          trialDays: z.coerce.number().int().min(0).max(3650).default(0),
          public: z.boolean().default(false),
          available: z.boolean().default(true),
        })
        .parse(data);
      const result = await row(
        db,
        `insert into access_plans(product,key,version,name,period,price,currency,device_limit,quota,trial_days,public,available) select $1,$2,coalesce(max(version),0)+1,$3,$4,$5,$6,$7,$8,$9,$10,$11 from access_plans where product=$1 and key=$2 returning id,version`,
        [
          p,
          a.key,
          a.name,
          a.period,
          a.price,
          a.currency,
          a.deviceLimit,
          a.quota,
          a.trialDays,
          a.public,
          a.available,
        ],
      );
      await db.query(
        "insert into access_plan_features(product,plan,feature) select $1,$2,unnest($3::text[])",
        [p, result.id, a.features],
      );
      return done(result);
    }
    if (action === "grant") {
      const a = z
        .object({
          member: id,
          feature: key.optional(),
          plan: id.optional(),
          group: key.optional(),
          ...dates,
        })
        .parse(data);
      const plan = a.plan ? await currentPlan(db, p, a.plan) : null;
      return done(
        await row(
          db,
          `insert into access_subscriptions(product,member_id,plan,feature,group_key,starts,ends,status,source) values($1,$2,$3,$4,$5,coalesce($6,now()),coalesce($7::timestamptz,coalesce($6,now())+case $8::text when 'monthly' then interval '1 month' when 'yearly' then interval '1 year' end),'active','manual') returning id`,
          [
            p,
            a.member,
            a.plan,
            a.feature,
            a.group,
            a.starts,
            a.ends,
            plan?.period,
          ],
        ),
      );
    }
    if (action === "subscription" || action === "license") {
      const a = z
        .object({
          id,
          status: z.enum(["active", "suspended", "cancelled", "revoked"]),
          plan: id.optional(),
          ends: dates.ends,
        })
        .parse(data);
      const sub = action === "subscription";
      if (!sub && a.status === "cancelled") fail("INVALID_INPUT");
      if (a.plan) await currentPlan(db, p, a.plan);
      const change = sub && (a.plan || a.ends !== undefined);
      return done(
        await row(
          db,
          `update access_${sub ? "subscriptions" : "licenses"} set updated_at=now(),status=${sub ? "case when source='trial' and $3='active' then 'trialing' else $3 end" : "$3"},revoked_at=case when $3='revoked' then now() end,revoke_reason=case when $3='revoked' then $4 end ${change ? ",plan=coalesce($5,plan),ends=case when $6 then $7 else ends end" : ""} where product=$1 and id=$2 and status not in ('revoked','cancelled') ${change ? "and source='manual'" : ""} returning id`,
          [
            p,
            a.id,
            a.status,
            reason,
            ...(change ? [a.plan, a.ends !== undefined, a.ends] : []),
          ],
        ),
      );
    }
    if (action === "issue") {
      const a = z
        .object({
          kind: z.enum([
            "gift",
            "single",
            "limited",
            "lifetime",
            "test",
            "internal",
            "invite",
            "enterprise",
          ]),
          plan: id.optional(),
          program: id.optional(),
          member: id.optional(),
          count: amount.max(100).default(1),
          uses: amount.default(1),
          days: amount.optional(),
          ...dates,
        })
        .parse(data);
      if (
        (a.kind === "invite") !== !!a.program ||
        (a.kind === "single" && a.uses !== 1) ||
        (a.kind === "limited" && !a.ends && !a.days) ||
        (a.kind === "lifetime" && (a.ends || a.days))
      )
        fail("INVALID_INPUT");
      if (a.plan) await currentPlan(db, p, a.plan);
      const codes: string[] = [],
        ids: string[] = [];
      for (let n = 0; n < a.count; n++) {
        const code = "KU-" + random();
        const r = await row(
          db,
          `insert into access_licenses(product,kind,plan,program,member_id,digest,mask,max_uses,days,starts,ends) values($1,$2,$3,$4,$5,$6,$7,$8,$9,coalesce($10,now()),$11) returning id`,
          [
            p,
            a.kind,
            a.plan,
            a.program,
            a.member,
            digest(code),
            "KU-••••" + code.slice(-5),
            a.uses,
            a.days,
            a.starts,
            a.ends,
          ],
        );
        codes.push(code);
        ids.push(r.id);
      }
      return done({ codes, id: ids.join(",") });
    }
    if (action === "program") {
      const a = z
        .object({
          id: id.optional(),
          name: str,
          status: z.enum([
            "draft",
            "recruiting",
            "active",
            "closed",
            "archived",
          ]),
          platforms,
          channel: z.enum(["alpha", "beta", "development", "internal"]),
          capacity: amount,
          public: z.boolean().default(false),
          ...dates,
        })
        .parse(data);
      const v = [
        p,
        a.name,
        a.status,
        a.platforms,
        a.channel,
        a.capacity,
        a.public,
        a.starts,
        a.ends,
      ];
      if (a.id) await capacity(db, p, a.id, a.capacity, 0);
      return done(
        await row(
          db,
          a.id
            ? "update access_programs set name=$2,status=$3,platforms=$4,channel=$5,capacity=$6,public=$7,starts=coalesce($8,starts),ends=$9,updated_at=now() where product=$1 and id=$10 returning id"
            : "insert into access_programs(product,name,status,platforms,channel,capacity,public,starts,ends) values($1,$2,$3,$4,$5,$6,$7,coalesce($8,now()),$9) returning id",
          a.id ? [...v, a.id] : v,
        ),
      );
    }
    if (action === "review") {
      const a = z
        .object({
          ids: z.array(id).min(1).max(500),
          status: z.enum(["approved", "waitlisted", "revoked"]),
        })
        .parse(data);
      for (const x of new Set(a.ids)) {
        const r = await row(
          db,
          "select a.program,a.status,b.capacity,b.status program_status from access_applications a join access_programs b on a.program=b.id where a.product=$1 and a.id=$2",
          [p, x],
        );
        if (a.status === "approved" && r.status !== "approved") {
          if (!["active", "recruiting"].includes(r.program_status)) fail();
          await capacity(db, p, r.program, r.capacity, 1);
        }
        await db.query(
          "update access_applications set status=$3,updated_at=now(),revoked_at=case when $3='revoked' then now() end,revoke_reason=case when $3='revoked' then $4 end where product=$1 and id=$2",
          [p, x, a.status, reason],
        );
      }
      return done({ id: a.ids.join(",") });
    }
    if (action === "reset" || action === "revoke") {
      const x = id.parse(action === "reset" ? data.member : data.id);
      await db.query(
        `update access_devices set status='revoked',revoked_at=now(),revoke_reason=$3 where product=$1 and ${action === "reset" ? "member_id" : "id"}=$2 and status='active'`,
        [p, x, reason],
      );
      return done({ id: x });
    }
    fail("INVALID_INPUT");
  });
}
async function capacity(
  db: PoolClient,
  p: string,
  program: string,
  max: number,
  extra: number,
) {
  const r = await row(
    db,
    "select count(*)::int n from access_applications where product=$1 and program=$2 and status='approved'",
    [p, program],
  );
  if (r.n + extra > max) fail("CAPACITY");
}

async function active(db: PoolClient, m: string, p: string) {
  await row(
    db,
    "select 1 from members m join ku_products p on p.id=$2 where m.id=$1 and m.status='active' and p.enabled for share",
    [m, p],
  );
}
async function proof(
  db: PoolClient,
  m: string,
  p: string,
  d: Data,
  pem: string,
) {
  const nonce = key.parse(d.nonce);
  const signature = Buffer.from(str.parse(d.signature), "base64");
  let pub;
  try {
    pub = createPublicKey(pem);
  } catch {
    fail("INVALID_KEY");
  }
  if (
    pub.asymmetricKeyType !== "ed25519" ||
    !verify(null, Buffer.from(nonce), pub, signature)
  )
    fail("INVALID_PROOF");
  await row(
    db,
    "delete from access_proofs where member_id=$1 and product=$2 and nonce=$3 and expires_at>now() returning nonce",
    [m, p, nonce],
  );
  return pub.export({ type: "spki", format: "pem" }).toString();
}
async function deviceLimit(db: PoolClient, m: string, p: string) {
  const r = await row(
    db,
    "select coalesce(max(p.device_limit),0) n " + grants,
    [m, p],
  );
  return r.n as number;
}
export async function mutate(
  memberId: string,
  action: string,
  data: Data,
  product?: string,
) {
  return atomic(async (db) => {
    const m = id.parse(memberId),
      p = key.parse(product ?? data.product);
    if (product && data.product && data.product !== product) fail();
    await lock(db, p);
    await active(db, m, p);
    const done = async (r: Record<string, unknown>) => {
      await audit(db, p, m, "member", action, "self", String(r.id ?? ""));
      return r;
    };
    if (action === "trial") {
      const a = await currentPlan(db, p, id.parse(data.plan));
      if (!a.public || !a.trial_days) fail();
      return done(
        await row(
          db,
          `insert into access_subscriptions(product,member_id,source,plan,trial_key,status,starts,ends) values($1,$2,'trial',$3,$4,'trialing',now(),now()+make_interval(days=>$5)) returning id,ends`,
          [p, m, a.id, a.key, a.trial_days],
        ),
      );
    }
    if (action === "redeem") {
      const code = str.parse(data.code);
      const a = await row(
        db,
        `select * from access_licenses l where product=$1 and digest=$2 and (member_id is null or member_id=$3) and ${live("l")} for update`,
        [p, digest(code), m],
      );
      const previous = (
        await db.query(
          `select id from ${a.program ? "access_applications" : "access_subscriptions"} where license=$1 and member_id=$2 and status in ('approved','active')`,
          [a.id, m],
        )
      ).rows[0];
      if (previous) return { id: previous.id, duplicate: true };
      if (a.uses >= a.max_uses) fail("CONFLICT");
      await db.query(
        "update access_licenses set activated_at=coalesce(activated_at,now()),ends=least(ends,coalesce(activated_at,now())+make_interval(days=>days)),uses=uses+1,updated_at=now() where id=$1",
        [a.id],
      );
      if (a.program) {
        const b = await row(
          db,
          `select capacity from access_programs b where id=$1 and status in ('active','recruiting') and ${windowSql("b")}`,
          [a.program],
        );
        await capacity(db, p, a.program, b.capacity, 1);
        return done(
          await row(
            db,
            `insert into access_applications(product,member_id,program,license,status) values($1,$2,$3,$4,'approved') on conflict(product,program,member_id) do update set status='approved',license=$4,updated_at=now() where access_applications.status in ('pending','waitlisted') returning id`,
            [p, m, a.program, a.id],
          ),
        );
      }
      return done(
        await row(
          db,
          `insert into access_subscriptions(product,member_id,source,plan,license,status,starts,ends) select product,$2,'license',plan,id,'active',now(),ends from access_licenses where id=$1 returning id,ends`,
          [a.id, m],
        ),
      );
    }
    if (action === "apply") {
      const b = await row(
        db,
        `select id,capacity from access_programs b where product=$1 and id=$2 and public and status='recruiting' and ${windowSql("b")}`,
        [p, id.parse(data.program)],
      );
      return done(
        await row(
          db,
          `insert into access_applications(product,member_id,program,status) select $1,$2,$3,case when count(*)>=$4 then 'waitlisted' else 'pending' end from access_applications where program=$3 and status='approved' returning id,status`,
          [p, m, b.id, b.capacity],
        ),
      );
    }
    if (action === "feedback") {
      await row(
        db,
        `select 1 from access_programs b join access_applications a on b.id=a.program left join access_licenses l on l.id=a.license where a.product=$1 and a.member_id=$2 and b.id=$3 and ${validBeta}`,
        [p, m, id.parse(data.program)],
      );
      return done(
        await row(
          db,
          "update access_applications set feedback=$4,updated_at=now() where product=$1 and member_id=$2 and program=$3 and status='approved' returning id",
          [
            p,
            m,
            data.program,
            z.string().trim().min(1).max(3000).parse(data.text),
          ],
        ),
      );
    }
    if (action === "challenge") {
      await db.query("delete from access_proofs where expires_at<=now()");
      const n = await row(
        db,
        "select count(*)::int n from access_proofs where product=$1 and member_id=$2",
        [p, m],
      );
      if (n.n >= 30) fail("TOO_MANY");
      return row(
        db,
        "insert into access_proofs(product,member_id,nonce) values($1,$2,$3) returning nonce,expires_at",
        [p, m, random()],
      );
    }
    if (action === "register") {
      const a = z
        .object({
          publicKey: z.string().max(800),
          name: str,
          platform,
          version,
        })
        .parse(data);
      const pub = await proof(db, m, p, data, a.publicKey);
      const n = await row(
        db,
        "select count(*)::int n from access_devices where product=$1 and member_id=$2 and status='active' and public_key<>$3",
        [p, m, pub],
      );
      if (n.n >= (await deviceLimit(db, m, p))) fail("DEVICE_LIMIT");
      return done(
        await row(
          db,
          `insert into access_devices(product,member_id,name,platform,version,public_key) values($1,$2,$3,$4,$5,$6) on conflict(product,public_key) do update set name=$3,version=$5,last_used_at=now() where access_devices.member_id=$2 and access_devices.status='active' and access_devices.platform=$4 returning id`,
          [p, m, a.name, a.platform, a.version, pub],
        ),
      );
    }
    if (action === "rename" || action === "revoke") {
      return done(
        await row(
          db,
          `update access_devices set ${action === "rename" ? "name=$4" : "status='revoked',revoked_at=now(),revoke_reason='self'"} where product=$1 and member_id=$2 and id=$3 and status='active' returning id`,
          [
            p,
            m,
            id.parse(data.id),
            ...(action === "rename" ? [str.parse(data.name)] : []),
          ],
        ),
      );
    }
    fail("INVALID_INPUT");
  });
}
const validBeta = `b.status='active' and ${windowSql("b")} and a.status='approved' and (a.license is null or ${live("l")})`;
async function approved(db: PoolClient, m: string, p: string, os: string) {
  return new Set<string>(
    (
      await db.query(
        `select b.id from access_programs b join access_applications a on b.id=a.program left join access_licenses l on l.id=a.license where a.member_id=$1 and a.product=$2 and ${validBeta} and (cardinality(b.platforms)=0 or $3=any(b.platforms))`,
        [m, p, os],
      )
    ).rows.map((x) => x.id),
  );
}
export async function qualified(
  memberId: string,
  product: string,
  program: string,
  platform: string,
) {
  return atomic(async (db) => {
    await active(db, memberId, product);
    return (await approved(db, memberId, product, platform.toLowerCase())).has(
      program,
    );
  }).catch(() => false);
}
export async function dashboard(memberId: string, product?: string) {
  return atomic(async (db) => {
    const m = id.parse(memberId);
    await row(db, "select 1 from members where status='active' and id=$1", [m]);
    const all = async (sql: string) =>
      (await db.query(sql, [m, product ?? null])).rows;
    const own = "member_id=$1 and ($2::text is null or product=$2)";
    const products = await all(
      `select id,name from ku_products where enabled and ($2::text is null or id=$2) and (exists(select 1 from access_subscriptions s where s.member_id=$1 and s.product=ku_products.id) or exists(select 1 from ku_links l where l.member_id=$1 and l.product=ku_products.id) or exists(select 1 from ku_grants g join ku_clients c on g.client_id=c.id where g.member_id=$1 and c.product=ku_products.id and c.enabled and g.expires_at>now()) or exists(select 1 from access_applications a where a.member_id=$1 and a.product=ku_products.id))`,
    );
    const plans = await all(
      `select id,product,name,key,period,price,currency,trial_days,quota,device_limit,not exists(select 1 from access_subscriptions s where s.member_id=$1 and s.product=a.product and s.trial_key=a.key) as untried from access_plans a where public and available and ($2::text is null or product=$2) and exists(select 1 from ku_products k where k.id=a.product and k.enabled) and not exists(select 1 from access_plans b where b.product=a.product and b.key=a.key and b.version>a.version)`,
    );
    const licenses = await all(
      `select id,product,kind,mask,activated_at,ends,case when ends<=now() and status='active' then 'expired' else status end status from access_licenses l where ($2::text is null or l.product=$2) and (l.member_id=$1 or exists(select 1 from access_subscriptions s where s.member_id=$1 and s.license=l.id) or exists(select 1 from access_applications a where a.member_id=$1 and a.license=l.id))`,
    );
    const subscriptions = await all(
      `select s.id,s.product,s.source,s.plan,p.name,s.starts,s.ends,p.device_limit,p.quota,case when s.status not in ('active','trialing') then s.status when l.status in ('revoked','suspended') then l.status when s.ends<=now() or l.ends<=now() then 'expired' when s.starts>now() then 'scheduled' else s.status end as status from access_subscriptions s left join access_plans p on p.id=s.plan left join access_licenses l on l.id=s.license where s.member_id=$1 and ($2::text is null or s.product=$2) and s.plan is not null`,
    );
    const devices = await all(
      "select " + safeDevice + " from access_devices where " + own,
    );
    const beta = await all(
      `select b.id,b.product,b.name,b.status,b.starts,b.ends,b.channel,b.platforms,case when a.license is not null and not ${live("l")} then 'revoked' else a.status end application from access_programs b left join access_applications a on a.program=b.id and a.member_id=$1 left join access_licenses l on l.id=a.license join ku_products k on b.product=k.id where k.enabled and ($2::text is null or b.product=$2) and b.status<>'draft' and ((b.public and b.status in ('active','recruiting')) or (a.status='approved' and (a.license is null or ${live("l")})))`,
    );
    const notifications = await all(
      "select action,created_at from member_events where member_id=$1 and $2::text is null order by created_at desc limit 50",
    );
    return {
      products,
      plans,
      licenses,
      subscriptions,
      devices,
      beta,
      notifications,
    };
  });
}

async function decisions(
  db: PoolClient,
  m: string,
  p: string,
  d: Data,
  feature?: string,
  explain = false,
) {
  const c = (
    await db.query(
      `select platform,environment from ku_clients c join ku_products k on c.product=k.id join members m on m.id=$1 where m.status='active' and k.enabled and c.enabled and c.product=$2 and c.id=$3`,
      [m, p, d.client],
    )
  ).rows[0];
  if (
    !c ||
    (!explain && c.environment !== (process.env.KU_ENVIRONMENT || "production"))
  )
    return [];
  const os = c.platform;
  const list = (
    await db.query(
      `select f.*,${windowSql("f")} in_window from access_features f where product=$1 and ($2::text is null or key=$2)`,
      [p, feature],
    )
  ).rows;
  const sources = (
    await db.query(
      `select s.id,s.group_key,s.feature,p.device_limit,p.quota,array(select feature from access_plan_features where plan=p.id) features ${grants}`,
      [m, p],
    )
  ).rows;
  const beta = await approved(db, m, p, os);
  let device: string | undefined;
  let deviceRank = Infinity;
  if (d.device) {
    const a = (
      await db.query(
        "select *,row_number() over(order by created_at,id) as position from access_devices where product=$1 and member_id=$2 and status='active' order by created_at,id limit $3",
        [p, m, await deviceLimit(db, m, p)],
      )
    ).rows.find((r) => r.id === d.device && r.platform === os);
    if (a) {
      if (!explain) {
        await proof(db, m, p, d, a.public_key);
        await db.query(
          "update access_devices set last_used_at=now() where id=$1",
          [a.id],
        );
      }
      device = a.id;
      deviceRank = Number(a.position);
    }
  }
  return list.map((f) => {
    let reason = "DENIED",
      source: string | undefined;
    const group = sources.find(
      (s) => s.group_key && f.groups.includes(s.group_key),
    );
    const direct = sources.find((s) => s.feature === f.key);
    const eligible = sources.filter(
      (s) =>
        s.features.includes(f.key) &&
        (!s.device_limit || deviceRank <= s.device_limit),
    );
    const plan = eligible.sort(
      (a, b) => (b.quota ?? Infinity) - (a.quota ?? Infinity),
    )[0];
    if (f.emergency || f.mode === "off") reason = "DISABLED";
    else if (
      f.development !== "ready" ||
      f.testing !== "passed" ||
      f.deployment !== "live"
    )
      reason = "NOT_READY";
    else if (!f.in_window) reason = "TIME";
    else if (
      !["private", "public"].includes(f.publication) ||
      (f.publication === "private" && ["public", "plan"].includes(f.mode))
    )
      reason = "PRIVATE";
    else if (
      (f.environment && f.environment !== c.environment) ||
      (d.environment && d.environment !== c.environment)
    )
      reason = "ENVIRONMENT";
    else if (
      (f.platforms.length && !f.platforms.includes(os)) ||
      (d.platform && d.platform !== os)
    )
      reason = "PLATFORM";
    else if (
      f.min_version &&
      (typeof d.version !== "string" ||
        !semver.valid(d.version) ||
        semver.lt(d.version, f.min_version))
    )
      reason = "VERSION";
    else if (f.devices.length && !f.devices.includes(device)) reason = "DEVICE";
    else if (
      parseInt(digest(m + ":" + f.id).slice(0, 8), 16) % 100 >=
      f.rollout
    )
      reason = "ROLLOUT";
    else if (f.mode === "public") reason = "ALLOW";
    else if (f.mode === "members") {
      if (f.members.includes(m) || direct || group) {
        reason = "ALLOW";
        source = direct?.id ?? group?.id;
      }
    } else if (f.mode === "plan") {
      if (direct || plan) {
        reason = "ALLOW";
        source = direct?.id ?? plan?.id;
      } else
        reason = sources.some((s) => s.features.includes(f.key))
          ? "DEVICE"
          : "PLAN";
    } else if (f.mode === "beta") {
      if (beta.has(f.program)) {
        reason = "ALLOW";
        source = f.program;
      } else reason = "BETA";
    } else if (f.mode === "internal" || f.mode === "developer") {
      const role = sources.find((s) => s.group_key === f.mode);
      if (role) {
        reason = "ALLOW";
        source = role.id;
      } else reason = "GROUP";
    }
    return {
      key: f.key,
      name: f.name,
      description: f.description,
      category: f.category,
      allowed: reason === "ALLOW",
      visible:
        reason === "ALLOW" ||
        (reason === "PLAN" && f.upgrade && f.publication === "public"),
      reason,
      source,
      cap: f.mode === "plan" && !direct ? plan?.quota : null,
    };
  });
}
export async function features(
  memberId: string,
  product: string,
  context: Data,
) {
  return atomic(async (db) =>
    (await decisions(db, memberId, product, context))
      .filter((f) => f.visible)
      .map(({ key, name, description, category, allowed }) => ({
        key,
        name,
        description,
        category,
        allowed,
      })),
  );
}
export async function allowed(
  memberId: string,
  product: string,
  key: string,
  context: Data,
) {
  return atomic(async (db) => {
    const result = (await decisions(db, memberId, product, context, key))[0];
    if (!result) return false;
    await audit(db, product, memberId, "policy", "execute", result.reason, key);
    return result.allowed;
  }).catch(() => false);
}
export interface BillingProvider {
  verifyReceipt(receipt: string): Promise<{
    reference: string;
    product: string;
    planVersion: string;
    member: string;
    ends: Date;
  }>;
}

export async function executeFeature(
  m: string,
  p: string,
  k: string,
  d: Data,
  op: string,
) {
  return atomic(async (db) => {
    await lock(db, p);
    const result = (await decisions(db, m, p, d, k))[0];
    if (!result?.allowed) {
      await audit(db, p, m, "policy", "denied", result?.reason || "DENIED");
      return null;
    }
    const args = [m, p, k, op];
    const inserted = await db.query(
      "insert into access_usage(member_id,product,feature,operation) values($1,$2,$3,$4) on conflict do nothing",
      args,
    );
    if (inserted.rowCount && result.cap != null) {
      const usage = await row(
        db,
        "select count(*)::int n from access_usage where member_id=$1 and product=$2 and feature=$3",
        args.slice(0, 3),
      );
      if (usage.n > result.cap) fail("LIMIT");
    }
    if (inserted.rowCount)
      await audit(db, p, m, "policy", "execute", "ALLOW", k);
    return { allowed: true, operation: op, replay: !inserted.rowCount };
  });
}
