import { afterAll, expect, test, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { TOTP } from "otpauth";
import { closeDb, getPool } from "../src/platform/db";
import { open } from "../src/identity/grants";
import { GET, POST, retireMembers } from "../src/identity/member";
import { notify } from "../src/identity/mail";
vi.mock("../src/identity/mail", () => ({ notify: vi.fn(async () => {}) }));
const isolated =
  !!process.env.QUALITY_DATABASE_URL &&
  process.env.QUALITY_DATABASE_URL === process.env.DATABASE_URL;
const origin = "http://127.0.0.1:34022";
const post = (action: string, data: object, cookie = "", from = origin) =>
  POST(
    new Request(origin + "/api/member?action=" + action, {
      method: "POST",
      headers: { origin: from, "content-type": "application/json", cookie },
      body: JSON.stringify(data),
    }),
  );
const get = (cookie: string) =>
  GET(new Request(origin + "/api/member", { headers: { cookie } }));
const latest = () =>
  vi
    .mocked(notify)
    .mock.calls.filter((call) => call[3])
    .at(-1)![3]!
    .split("#token=")[1];
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeDb();
});
test.skipIf(!isolated)(
  "Member verification, multiple sessions, credential rotation and expiry",
  async () => {
    vi.stubEnv("KU_ORIGIN", origin);
    vi.stubEnv("KU_KEY", randomBytes(32).toString("base64"));
    const db = getPool();
    const username = randomBytes(8).toString("hex"),
      email = username + "@example.org";
    const password = randomBytes(24).toString("hex");
    const form = {
      email,
      username,
      password,
      confirm: password,
      displayName: "會員",
      terms: true,
      privacy: true,
    };
    expect(
      (await post("register", form, "", "https://evil.invalid")).status,
    ).toBe(403);
    const short = "seven!7";
    expect(
      (await post("register", { ...form, password: short, confirm: short })).status,
    ).toBe(400);
    expect((await post("register", form)).status).toBe(200);
    const token = latest();
    expect((await post("register", form)).status).toBe(200);
    expect(vi.mocked(notify).mock.calls.length).toBe(1);
    const id = (
      await db.query("select id from members where email=$1", [email])
    ).rows[0].id;
    await db.query(
      "update member_challenges set expires_at=now() where member_id=$1",
      [id],
    );
    expect((await post("verify", { token })).status).toBe(400);
    await post("resend", { email });
    const pair = await Promise.all([
      post("verify", { token: latest() }),
      post("verify", { token: latest() }),
    ]);
    expect(pair.map((r) => r.status).sort()).toEqual([200, 400]);
    const login = { identifier: username, password };
    const session = async () =>
      (await post("login", login)).headers.get("set-cookie")!.split(";")[0];
    const stale = await session();
    await db.query(
      "update member_sessions set last_used_at=now()-interval '13 hours' where member_id=$1",
      [id],
    );
    expect((await get(stale)).status).toBe(401);
    const absolute = await session();
    await db.query(
      "update member_sessions set expires_at=now()-interval '1 minute' where member_id=$1",
      [id],
    );
    expect((await get(absolute)).status).toBe(401);
    const revoked = await session();
    const active = (await (await get(revoked)).json()).sessions[0];
    expect((await post("revoke", { id: active.id }, revoked)).status).toBe(200);
    expect((await get(revoked)).status).toBe(401);
    const first = await session(),
      second = await session();
    expect((await get(first)).status).toBe(200);
    expect((await post("others", {}, second)).status).toBe(200);
    expect((await get(first)).status).toBe(401);
    const changed = "new-" + email;
    expect(
      (await post("email", { email: changed, password }, second)).status,
    ).toBe(200);
    expect((await post("verify", { token: latest() })).status).toBe(200);
    expect((await get(second)).status).toBe(401);
    const third = await session();
    await post("forgot", { email: changed });
    const next = randomBytes(20).toString("hex");
    expect(
      (await post("reset", { token: latest(), password: next, confirm: next }))
        .status,
    ).toBe(200);
    expect((await get(third)).status).toBe(401);
    expect((await post("login", login)).status).toBe(401);
    login.password = next;
    const fourth = await session();
    expect((await post("setup", { password: next }, fourth)).status).toBe(200);
    const secret = open(
      (await db.query("select setup_secret from members where id=$1", [id]))
        .rows[0].setup_secret,
      id,
    );
    const otp = new TOTP({ secret });
    const code = otp.generate();
    const enabled = await post("enable", { password: next, code }, fourth);
    expect(enabled.status).toBe(200);
    const codes = (await enabled.json()).codes;
    expect((await post("login", { ...login, code })).status).toBe(401);
    expect(
      (
        await post("login", {
          ...login,
          code: otp.generate({ timestamp: Date.now() + 30000 }),
        })
      ).status,
    ).toBe(200);
    const recovered = await post("login", { ...login, code: codes[0] });
    expect(recovered.status).toBe(200);
    expect((await post("login", { ...login, code: codes[0] })).status).toBe(
      401,
    );
    const fifth = recovered.headers.get("set-cookie")!.split(";")[0];
    expect(
      (await post("delete", { password: next, code: codes[1] }, fifth)).status,
    ).toBe(200);
    expect(
      (await post("cancel", { password: next, code: codes[2] }, fifth)).status,
    ).toBe(200);
    expect(
      (await post("delete", { password: next, code: codes[3] }, fifth)).status,
    ).toBe(200);
    await db.query("update members set delete_at=now() where id=$1", [id]);
    await retireMembers();
    expect((await get(fifth)).status).toBe(401);
    expect(
      (await db.query("select status from members where id=$1", [id])).rows[0]
        .status,
    ).toBe("deleted");
  },
  30000,
);
test.skipIf(!isolated)(
  "Invalid passwords are throttled for unknown identifiers",
  async () => {
    vi.stubEnv("KU_ORIGIN", origin);
    const identifier = randomBytes(10).toString("hex");
    for (let i = 0; i < 11; i++)
      expect(
        (await post("login", { identifier, password: "wrong" })).status,
      ).toBe(i === 10 ? 429 : 401);
  },
  20000,
);
