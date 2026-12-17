import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { expect, test, vi } from "vitest";
import { POST, GET } from "../src/app/api/connections/route";
import { POST as member } from "../src/identity/member";
import { digest, seal } from "../src/identity/grants";
import { getPool, closeDb } from "../src/platform/db";

vi.mock("../src/identity/mail", () => ({ notify: vi.fn(async () => {}) }));
const isolated =
  !!process.env.QUALITY_DATABASE_URL &&
  process.env.QUALITY_DATABASE_URL === process.env.DATABASE_URL;
const token = () => randomBytes(24).toString("hex");

test.skipIf(!isolated)(
  "Conflicting product claims are atomic, scoped and single-use",
  async () => {
    const origin = "http://127.0.0.1:34212";
    vi.stubEnv("KU_ORIGIN", origin);
    vi.stubEnv("KU_KEY", randomBytes(32).toString("base64"));
    const db = getPool();
    const client = randomUUID(),
      secret = token(),
      local = randomUUID();
    vi.stubEnv("KU_RECOVERY_ENDPOINTS",JSON.stringify({[client]:"https://example.invalid/fallback"}))
    const headers = { origin, "content-type": "application/json" };
    const endpoint = origin + "/api/connections";
    const identities: string[] = [];
    const names: string[] = [];
    async function create() {
      const username = token().slice(0, 16),
        password = token();
      names.push(username);
      async function user(action: string, data: object) {
        return member(
          new Request(origin + "/api/member?action=" + action, {
            method: "POST",
            headers,
            body: JSON.stringify(data),
          }),
        );
      }
      expect(
        (
          await user("register", {
            username,
            password,
            confirm: password,
            displayName: username,
            email: username + "@example.org",
            terms: true,
            privacy: true,
          })
        ).status,
      ).toBe(200);
      const id = (
        await db.query(
          "update members set status='active',verified_at=now() where username=$1 returning id",
          [username],
        )
      ).rows[0].id;
      identities.push(id);
      const cookie = (
        await user("login", { identifier: username, password })
      ).headers
        .get("set-cookie")!
        .split(";")[0];
      const access = token(),
        grant = digest(token());
      await db.query(
        "insert into ku_grants(id,client_id,member_id,scope,expires_at) values($1,$2,$3,'openid',now()+interval '10 minutes')",
        [grant, client, id],
      );
      await db.query(
        "insert into ku_objects(model,key,grant_key,client_id,data,expires_at) values('AccessToken',$1,$2,$3,$4,now()+interval '10 minutes')",
        [
          digest(access),
          grant,
          client,
          seal("{}", "AccessToken" + digest(access)),
        ],
      );
      return {
        id,
        grant,
        async offer(fallback: boolean, credential = secret) {
          return (
            await POST(
              new NextRequest(endpoint, {
                method: "POST",
                headers: { ...headers, authorization: "Bearer " + access },
                body: JSON.stringify({
                  client,
                  secret: credential,
                  local,
                  fallback,
                }),
              }),
            )
          ).status;
        },
        async change(
          action: string,
          id: string,
          pw = password,
          source = origin,
        ) {
          return (
            await POST(
              new NextRequest(endpoint, {
                method: "POST",
                headers: { ...headers, origin: source, cookie },
                body: JSON.stringify({ action, id, password: pw }),
              }),
            )
          ).status;
        },
        async read() {
          return (
            await GET(new NextRequest(endpoint, { headers: { cookie } }))
          ).json();
        },
      };
    }
    try {
      await db.query(
        "insert into ku_clients(id,name,product,kind,secret,redirects,logouts,scopes) values($1,'QA',$1,'web',$2,'{}','{}','{openid}')",
        [client, seal(secret)],
      );
      const a = await create(),
        b = await create();
      expect((await GET(new NextRequest(endpoint))).status).toBe(403);
      expect(await a.offer(true, token())).toBe(403);
      expect(await a.offer(true)).toBe(201);
      const old = (await a.read()).pending[0].id;
      expect(await b.change("cancel", old)).toBe(409);
      expect(await b.change("confirm", old)).toBe(409);
      expect(await a.change("confirm", old, "bad")).toBe(403);
      expect(
        await a.change("confirm", old, undefined, "https://evil.invalid"),
      ).toBe(403);
      expect(await a.change("cancel", old)).toBe(200);
      expect(await a.change("confirm", old)).toBe(409);
      expect(await a.offer(false)).toBe(201);
      expect(await b.offer(false)).toBe(201);
      const x = (await a.read()).pending[0].id,
        y = (await b.read()).pending[0].id;
      const result = await Promise.all([
        a.change("confirm", x),
        b.change("confirm", y),
      ]);
      expect([...result].sort()).toEqual([200, 409]);
      const [winner, loser] = result[0] === 200 ? [a, b] : [b, a];
      const link = (await winner.read()).links[0];
      expect(link.local_id).toBe(local);
      expect((await loser.read()).links).toEqual([]);
      expect(await a.change("confirm", x)).toBe(409);
      expect(await b.change("confirm", y)).toBe(409);
      expect(await loser.change("unlink", link.id)).toBe(409);
      expect(await winner.change("unlink", link.id)).toBe(409);
      expect(await loser.change("revoke", winner.grant)).toBe(409);
      expect(await winner.change("revoke", winner.grant)).toBe(200);
      expect(await winner.offer(true)).toBe(403);
    } finally {
      try {
        await db.query("delete from ku_objects where client_id=$1", [client]);
        await db.query("delete from ku_grants where client_id=$1", [client]);
        await db.query("delete from ku_links where product=$1", [client]);
        await db.query("delete from ku_clients where id=$1", [client]);
        for (const table of [
          "member_sessions",
          "member_challenges",
          "member_events",
        ])
          await db.query(
            "delete from " + table + " where member_id=any($1::uuid[])",
            [identities],
          );
        await db.query("delete from members where username=any($1::text[])", [
          names,
        ]);
        await db.query(
          "delete from member_limits where bucket=any($1::text[])",
          [names.map((name) => digest("mail:" + name + "@example.org"))],
        );
      } finally {
        vi.unstubAllEnvs();
        await closeDb();
      }
    }
  },
  30000,
);
