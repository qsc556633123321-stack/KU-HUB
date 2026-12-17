import {loginAdmin} from "./login-admin";
import { randomBytes, createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("Owner verifies KU ID admin operations, suspension, secret rotation and audit", async ({
  page,
  request,
  baseURL,
}) => {
  const {
    KUHUB_E2E_OWNER_EMAIL: email,
    KUHUB_E2E_OWNER_PASSWORD: password,
    QUALITY_DATABASE_URL: connectionString,
    KU_MAILBOX,
  } = process.env;
  test.skip(!email || !password || !connectionString || !KU_MAILBOX);
  test.setTimeout(60000);
  const db = new Client({ connectionString });
  await db.connect();
  const suffix = randomBytes(5).toString("hex");
  const username = "test" + suffix;
  const endpoint = "/api/admin/identity";
  const product = "qa-" + suffix;
  const token = randomBytes(32).toString("hex");
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const origin = new URL(baseURL!).origin;
  try {
    expect((await db.query("select current_database() db")).rows[0].db).toMatch(
      /^kuhub_qa_/,
    );
    const id = (
      await db.query(
        "insert into members(username,email,display_name,password_hash,status,verified_at) values($1,$2,'測試會員',$3,'active',now()) returning id",
        [username, username + "@example.test", randomBytes(24).toString("hex")],
      )
    ).rows[0].id;
    await db.query(
      "insert into member_sessions(member_id,agent,expires_at,token_hash) values ($1,'Browser QA',now()+interval '1 hour',$2)",
      [id, hash(token)],
    );
    const suspend = {
      action: "suspend",
      id,
      reason: "測試停權",
      confirm: true,
      password,
    };
    expect(
      (
        await request.post(endpoint, {
          headers: { Origin: origin, Cookie: "ku_session=" + token },
          data: suspend,
        })
      ).status(),
    ).toBe(401);
    const login=await loginAdmin(page.request,origin,email!,password!)
    expect(login.status()).toBe(200);
    const adminToken = login
      .headers()
      ["set-cookie"].split(";")[0]
      .split("=")[1];
    const post = (data: object) =>
      page.request.post(endpoint, {
        data,
        headers: {
          Origin: origin,
          "x-csrf-token": hash("kuhub-admin-csrf:" + adminToken),
        },
      });
    expect((await post({ ...suspend, password: "wrong" })).status()).toBe(403);
    await page.goto("/admin/users");
    await expect(page.getByText("@" + username)).toBeVisible();
    const viewport = page.viewportSize();
    for (const width of [320, 375, 390, 430, 768, 1024, 1280, 1440, 1765, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const cards = page.locator(".identity-admin .admin-stats article");
      await expect(cards).toHaveCount(8);
      expect(await cards.evaluateAll((items) => {
        const root = document.documentElement;
        return root.scrollWidth <= root.clientWidth && items.every((item) => {
          const box = item.getBoundingClientRect();
          return box.left >= 0 && box.right <= root.clientWidth && box.width > 0;
        });
      }), String(width)).toBe(true);
    }
    if (viewport) await page.setViewportSize(viewport);
    const shot = async (name: string) =>
      page.screenshot({
        path: "docs/blueprint/v4.2.1/screenshots/" + name + ".png",
        mask: [page.locator("td span.muted")],
        fullPage: true,
      });
    await shot("admin-users");
    await page.getByText("@" + username).click();
    await expect(page.getByText(/Browser QA/)).toBeVisible();
    const panel = page.locator(".admin-panel").filter({ hasText: "帳號管理" });
    await panel.locator("select").selectOption("suspend");
    await panel.locator("input[name=reason]").fill("測試停權");
    await panel.locator("input[type=password]").fill(password!);
    await panel.locator("input[type=checkbox]").check();
    const response = page.waitForResponse((r) => r.url().endsWith(endpoint));
    await panel.getByRole("button", { name: "暫停帳號" }).click();
    expect((await response).status()).toBe(200);
    expect(
      (
        await db.query(
          "select revoked_at from member_sessions where member_id=$1",
          [id],
        )
      ).rows[0].revoked_at,
    ).toBeTruthy();
    expect((await post({ ...suspend, action: "resume" })).status()).toBe(200);
    expect(
      (await db.query("select status from members where id=$1", [id])).rows[0]
        .status,
    ).toBe("active");
    const client = {
      ...suspend,
      id: product,
      product,
      name: "測試應用",
      kind: "web",
      action: "create",
      redirects: ["https://example.test/oidc"],
      logouts: [],
      scopes: ["openid"],
    };
    expect(
      (
        await post({ ...client, redirects: ["https://*.example.test/oidc"] })
      ).status(),
    ).toBe(400);
    const created = await post(client);
    expect(created.status()).toBe(200);
    const secret = (await created.json()).data.secret;
    const native=await post({...client, id:product+"-android",name:"Native QA",kind:"native",platform:"android",environment:"staging"})
    expect(native.status()).toBe(200)
    expect((await native.json()).data.secret).toBeUndefined()
    expect(typeof secret).toBe("string");
    await page.goto("/admin/applications");
    await expect(page.getByText("測試應用", { exact: true })).toBeVisible();
    expect((await page.content()).includes(secret)).toBe(false);
    await shot("admin-applications");
    const rotate = await post({ ...client, action: "rotate" });
    expect(rotate.status()).toBe(200);
    expect((await rotate.json()).data.secret !== secret).toBeTruthy();
    expect((await post({ ...client, action: "disable" })).status()).toBe(200);
    expect(
      (await db.query("select enabled from ku_clients where id=$1", [product]))
        .rows[0].enabled,
    ).toBe(false);
    expect(
      (
        await db.query(
          "select action from audit_logs where target_id=$1 and outcome='success'",
          [product],
        )
      ).rows.map((x) => x.action),
    ).toEqual(
      expect.arrayContaining([
        "identity.create",
        "identity.rotate",
        "identity.disable",
      ]),
    );
  } finally {
    await db.end();
  }
});
