import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { randomBytes } from "node:crypto";
import { loginAdmin } from "./login-admin";
test("Owner configures product, policy, plan, grant and beta approval", async ({
  page,
  baseURL,
}) => {
  const {
    QUALITY_DATABASE_URL: db,
    KUHUB_E2E_OWNER_EMAIL: email,
    KUHUB_E2E_OWNER_PASSWORD: password,
  } = process.env;
  if (!db || !email || !password || !baseURL) {
    test.skip();
    return;
  }
  test.setTimeout(90000);
  expect(new URL(db).pathname).toMatch(/^\/kuhub_qa_/);
  const c = new Client({ connectionString: db });
  await c.connect();
  try {
    const slug = "qa" + randomBytes(5).toString("hex");
    const {
      rows: [member],
    } = await c.query(
      "insert into members(username,email,display_name,password_hash,status,verified_at) values($1,$2,'QA member','disabled','active',now()) returning id",
      [slug, slug + "@example.test"],
    );
    const login = await loginAdmin(
      page.request,
      new URL(baseURL).origin,
      email,
      password,
    );
    expect(login.status()).toBe(200);
    await page.goto("/admin/access");
    const form = page.locator(".grant-panel form");
    const f = (name: string) => form.locator('[name="' + name + '"]');
    const tab = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    const submit = async () => {
      await f("reason").fill("本機授權驗收");
      await f("password").fill(password);
      await f("confirm").check();
      await tab("確認送出");
      await expect(page.locator(".receipt")).toHaveText("操作完成");
      await expect(f("password")).toBeEnabled();
    };
    const shot = async (name: string) => {
      await page.screenshot({
        fullPage: true,
        path: "docs/blueprint/v4.2.1/screenshots/" + name + ".png",
        mask: [f("password")],
      });
    };
    await expect(
      page
        .locator(".grant-panel > .deck select")
        .last()
        .locator('option[value="' + member.id + '"]'),
    ).toBeAttached();
    await f("product").fill(slug);
    await f("name").fill("測試工具");
    await f("enabled").check();
    await submit();
    await tab("功能政策");
    await f("key").fill("timeline");
    await f("name").fill("進階分析");
    for (const [name, value] of Object.entries({
      development: "ready",
      testing: "passed",
      deployment: "live",
      publication: "public",
      mode: "plan",
    }))
      await f(name).selectOption(value);
    await submit();
    for (const width of [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        String(width),
      ).toBeTruthy();
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await shot("policy");
    await tab("方案版本");
    await f("key").fill("pro");
    await f("name").fill("進階版");
    await f("features").selectOption("timeline");
    await f("available").check();
    await submit();
    await page
      .locator(".grant-panel > .deck select")
      .last()
      .selectOption(member.id);
    await tab("授予使用權");
    await f("plan").selectOption({ index: 1 });
    await submit();
    await expect(page.locator(".records")).toContainText("進階版");
    await shot("grant");
    await tab("封測計畫");
    await f("name").fill("跨平台測試");
    await f("capacity").fill("3");
    await f("status").selectOption("active");
    await submit();
    await c.query(
      "insert into access_applications(product,program,member_id,status) select product,id,$1,'pending' from access_programs where product=$2",
      [member.id, slug],
    );
    await page.reload();
    await page
      .locator(".grant-panel > .deck select")
      .first()
      .selectOption(slug);
    await tab("資格審核");
    await f("ids").selectOption({ index: 0 });
    await submit();
    await expect(page.locator(".records")).toContainText("approved");
    await shot("beta-review");
  } finally {
    await c.end();
  }
});
