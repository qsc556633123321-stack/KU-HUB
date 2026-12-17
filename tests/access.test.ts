import { expect, test, afterAll } from "vitest";
import { randomUUID, generateKeyPairSync, sign } from "node:crypto";
import {
  admin,
  mutate,
  features,
  allowed,
  dashboard,
  qualified,
  executeFeature,
} from "../src/access/engine";
import { getPool, closeDb } from "../src/platform/db";
const isolated =
  process.env.QUALITY_DATABASE_URL === process.env.DATABASE_URL &&
  /^kuhub_qa_/.test(
    new URL(process.env.DATABASE_URL || "http://localhost/").pathname.slice(1),
  );
const dbTest = test.skipIf(!isolated);
afterAll(closeDb);
async function setup() {
  const db = getPool(),
    actor = randomUUID(),
    p = randomUUID(),
    other = randomUUID(),
    m = randomUUID(),
    member2 = randomUUID();
  for (const id of [m, member2])
    await db.query(
      "insert into members(id,username,email,display_name,password_hash,status,verified_at) values($1,$2,$3,'QA','disabled','active',now())",
      [id, id, id + "@example.test"],
    );
  for (const id of [p, other])
    await db.query(
      "insert into ku_clients(id,name,product,kind,redirects,logouts,scopes) values($1,'QA',$1,'public','{}','{}','{openid}')",
      [id],
    );
  const a = async (action: string, d: Record<string, unknown>) =>
    admin(action, { product: p, reason: "QA", ...d }, actor) as Promise<{
      id: string;
      codes: string[];
      reason: string;
    }>;
  const u = async (action: string, d: Record<string, unknown>, member = m) =>
    mutate(member, action, { product: p, ...d }) as Promise<{
      id: string;
      nonce: string;
    }>;
  const f = (key: string, d: Record<string, unknown> = {}) =>
    a("feature", {
      key,
      name: key,
      development: "ready",
      testing: "passed",
      deployment: "live",
      publication: "public",
      mode: "public",
      ...d,
    });
  const plan = (key: string, extra: Record<string, unknown> = {}) =>
    a("plan", {
      key,
      name: key,
      features: ["pro"],
      period: "lifetime",
      ...extra,
    });
  return {
    db,
    p,
    other,
    m,
    member2,
    a,
    u,
    f,
    plan,
    context: { client: p, version: "1.2.0" },
  };
}
dbTest(
  "Access policy isolates products, release gates and grants; unpublished names stay server-side",
  async () => {
    const { db, p, other, m, a, f, plan, context } = await setup();
    await f("free");
    await f("pro", { mode: "plan" });
    await f("secret", { publication: "private", mode: "plan" });
    await f("internal", { mode: "internal", publication: "private" });
    const keys = async () =>
      (await features(m, p, context)).map((r) => r.key).sort();
    expect(await keys()).toEqual(["free"]);
    const v = await plan("pro", { features: ["pro", "secret", "internal"] });
    const g = await a("grant", { member: m, plan: v.id });
    expect(await keys()).toEqual(["free", "pro"]);
    expect(await features(m, p, { client: other })).toEqual([]);
    expect(await allowed(m, other, "pro", context)).toBe(false);
    expect(await allowed(m, p, "secret", context)).toBe(false);
    await plan("pro", { features: [] });
    expect(await allowed(m, p, "pro", context)).toBe(true);
    const direct = await a("grant", { member: m, feature: "pro" });
    await a("subscription", { id: g.id, status: "suspended" });
    expect(await allowed(m, p, "pro", context)).toBe(true);
    await a("subscription", { id: direct.id, status: "revoked" });
    expect(await allowed(m, p, "pro", context)).toBe(false);
    await a("subscription", { id: g.id, status: "active" });
    for (const setting of [
      { deployment: "offline" },
      { testing: "pending" },
      { development: "building" },
      { rollout: 0 },
      { minVersion: "2.0.0" },
      { environment: "staging" },
      { platforms: ["android"] },
      { emergency: true },
    ]) {
      await f("pro", { mode: "plan", ...setting });
      expect(await allowed(m, p, "pro", context)).toBe(false);
    }
    expect(
      (await a("explain", { member: m, key: "pro", ...context })).reason,
    ).toBe("DISABLED");
    await db.query("update members set status='suspended' where id=$1", [m]);
    expect(await keys()).toEqual([]);
  },
  30000,
);
dbTest(
  "License rows and trial versions enforce single activation, expiry, revocation and product scope",
  async () => {
    const { db, p, other, m, member2, a, u, f, plan, context } = await setup();
    await f("pro", { mode: "plan" });
    const v = await plan("pro", { trialDays: 5, public: true });
    const trial = await u("trial", { plan: v.id });
    expect(await allowed(m, p, "pro", context)).toBe(true);
    const v2 = await plan("pro", { trialDays: 7, public: true });
    await expect(u("trial", { plan: v2.id })).rejects.toThrow();
    const expire = (id: string) =>
      db.query(
        "update access_subscriptions set starts=now()-interval '1 day',ends=now() where id=$1",
        [id],
      );
    await expire(trial.id);
    expect(await allowed(m, p, "pro", context)).toBe(false);
    const manual = await a("grant", { plan: v2.id, member: m });
    await expire(manual.id);
    expect(await allowed(m, p, "pro", context)).toBe(false);
    const license = await a("issue", { kind: "limited", days: 2, plan: v2.id });
    const code = license.codes[0];
    await expect(u("redeem", { code, product: other })).rejects.toThrow();
    const results = await Promise.allSettled([
      u("redeem", { code }),
      u("redeem", { code }, member2),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const owner = results[0].status === "fulfilled" ? m : member2;
    await u("redeem", { code }, owner);
    expect(
      (
        await db.query("select uses from access_licenses where id=$1", [
          license.id,
        ])
      ).rows[0].uses,
    ).toBe(1);
    expect(await allowed(owner, p, "pro", context)).toBe(true);
    const info = await dashboard(owner, p);
    expect(JSON.stringify(info)).not.toContain(code);
    expect(info.licenses).toHaveLength(1);
    await db.query(
      "update access_licenses set starts=now()-interval '1 day',ends=now() where id=$1",
      [license.id],
    );
    expect(await allowed(owner, p, "pro", context)).toBe(false);
    await a("license", { id: license.id, status: "revoked" });
    await expect(u("redeem", { code }, owner)).rejects.toThrow();
    await expect(
      a("license", { id: license.id, status: "active" }),
    ).rejects.toThrow();
  },
  30000,
);
dbTest(
  "Signed devices, seat limits, one-shot proof and remote revocation",
  async () => {
    const { p, m, a, u, f, plan, context } = await setup();
    await f("pro", { mode: "plan" });
    const v = await plan("pro", { deviceLimit: 2 });
    await a("grant", { member: m, plan: v.id });
    async function create() {
      const pair = generateKeyPairSync("ed25519");
      const proof = async () => {
        const { nonce } = await u("challenge", {});
        return {
          nonce,
          signature: sign(null, Buffer.from(nonce), pair.privateKey).toString(
            "base64",
          ),
        };
      };
      const device = await u("register", {
        publicKey: pair.publicKey.export({ type: "spki", format: "pem" }),
        platform: "web",
        version: "1.0.0",
        name: "QA",
        ...(await proof()),
      });
      return { device: device.id, proof };
    }
    const first = await create();
    const results = await Promise.allSettled([create(), create()]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    await f("exclusive", { mode: "plan" });
    const narrow = await plan("single", {
      deviceLimit: 1,
      features: ["exclusive"],
    });
    await a("grant", { member: m, plan: narrow.id });
    const second = results.find((r) => r.status === "fulfilled")!.value;
    expect(
      await allowed(m, p, "exclusive", {
        ...context,
        device: second.device,
        ...(await second.proof()),
      }),
    ).toBe(false);
    expect(
      await allowed(m, p, "exclusive", {
        ...context,
        device: first.device,
        ...(await first.proof()),
      }),
    ).toBe(true);
    const base = { ...context, device: first.device };
    expect(await allowed(m, p, "pro", base)).toBe(false);
    const signed = { ...base, ...(await first.proof()) };
    expect(await allowed(m, p, "pro", signed)).toBe(true);
    expect(await allowed(m, p, "pro", signed)).toBe(false);
    await u("rename", { id: first.device, name: "Desk" });
    await u("revoke", { id: first.device });
    expect(
      await allowed(m, p, "pro", { ...base, ...(await first.proof()) }),
    ).toBe(false);
    await create();
  },
  30000,
);
dbTest(
  "Beta seat, invitations and waitlist do not bypass revocation",
  async () => {
    const { m, p, member2, a, u, f, context } = await setup();
    const config = {
      name: "Mobile beta",
      capacity: 1,
      channel: "beta",
      platforms: ["web", "android"],
      public: true,
    };
    const { id } = await a("program", { ...config, status: "recruiting" });
    await f("test", { mode: "beta", publication: "private", program: id });
    const x = await u("apply", { program: id });
    await a("review", { ids: [x.id], status: "approved" });
    const y = await u("apply", { program: id }, member2);
    await expect(
      a("review", { ids: [y.id], status: "approved" }),
    ).rejects.toThrow("CAPACITY");
    await a("program", { ...config, id, status: "active" });
    expect(await qualified(m, p, id, "android")).toBe(true);
    expect(await qualified(m, p, id, "windows")).toBe(false);
    expect(await allowed(m, p, "test", context)).toBe(true);
    await u("feedback", { program: id, text: "QA" });
    await a("review", { ids: [x.id], status: "revoked" });
    expect(await qualified(m, p, id, "android")).toBe(false);
    expect(await allowed(m, p, "test", context)).toBe(false);
    const invite = await a("issue", { kind: "invite", program: id });
    await u("redeem", { code: invite.codes[0] }, member2);
    expect(await allowed(member2, p, "test", context)).toBe(true);
    await a("license", { id: invite.id, status: "revoked" });
    expect(await allowed(member2, p, "test", context)).toBe(false);
  },
  30000,
);

dbTest(
  "Feature quota is serialized, idempotent and checked again after disable",
  async () => {
    const { p, m, f, plan, a, context } = await setup();
    await f("pro", { mode: "plan" });
    const v = await plan("metered", { quota: 1, deviceLimit: 0 });
    await a("grant", { plan: v.id, member: m });
    const op = randomUUID();
    const use = (id: string) => executeFeature(m, p, "pro", context, id);
    await Promise.all([use(op), use(op)]);
    await expect(use(randomUUID())).rejects.toThrow("LIMIT");
    await f("pro", { mode: "plan", emergency: true });
    expect(await use(op)).toBeNull();
  },
);
