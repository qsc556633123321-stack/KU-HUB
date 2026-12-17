import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { randomBytes, createHash } from "node:crypto";
test("Member center shows product rights, trial, redemption and beta application across viewports", async ({
  page,
  baseURL,
}) => {
  const { QUALITY_DATABASE_URL: db, KU_MAILBOX: mail } = process.env;
  if (!db || !mail || !baseURL) {
    test.skip();
    return;
  }
  test.setTimeout(90000);
  expect(new URL(db).pathname).toMatch(/^\/kuhub_qa_/);
  const c = new Client({ connectionString: db });
  await c.connect();
  try {
    const slug = "ui" + randomBytes(6).toString("hex"),
      email = slug + "@example.test",
      password = randomBytes(20).toString("hex");
    const post = async (action: string, data: object) =>
      expect(
        (
          await page.request.post("/api/member?action=" + action, {
            headers: { Origin: new URL(baseURL).origin },
            data,
          })
        ).ok(),
      ).toBe(true);
    await post("register", {
      email,
      username: slug,
      password,
      confirm: password,
      displayName: "晨曦",
      terms: true,
      privacy: true,
    });
    const messages = await (await fetch(mail + "/messages")).json();
    await post("verify", {
      token: messages
        .find((m: { email: string }) => m.email === email)
        .url.split("#token=")[1],
    });
    await post("login", { identifier: slug, password });
    await c.query("insert into ku_products(id,name) values($1,'測試工具')", [
      slug,
    ]);
    const {
      rows: [plan],
    } = await c.query(
      "insert into access_plans(product,key,name,version,period,device_limit,trial_days,public,available) values($1,'studio','創作工具方案',1,'monthly',2,7,true,true) returning id",
      [slug],
    );
    await c.query(
      "insert into access_programs(product,name,status,platforms,channel,capacity,public,starts) values($1,'跨平台封測','recruiting','{windows,android}','beta',10,true,now())",
      [slug],
    );
    const code = randomBytes(20).toString("hex");
    await c.query(
      "insert into access_licenses(product,kind,plan,digest,mask,max_uses,starts) values($1,'gift',$2,$3,'•••• 測試碼',1,now())",
      [slug, plan.id, createHash("sha256").update(code).digest("hex")],
    );
    const go = async (path: string) => {
      await page.goto("/account/" + path);
      await expect(
        page.locator(".kid-center article section").first(),
      ).toBeVisible();
    };
    const shot = async (name: string) =>
      page.screenshot({
        fullPage: true,
        path: "docs/blueprint/v4.2.1/screenshots/" + name + ".png",
      });
    await go("products");
    await page
      .locator(".kid-item")
      .filter({ hasText: "創作工具方案" })
      .getByRole("button")
      .click();
    await expect(page.locator(".kid-notice")).toBeVisible();
    await go("subscriptions");
    await expect(page.getByText(/試用中/)).toBeVisible();
    await go("redeem");
    await page.locator("[name=product]").fill(slug);
    await page.locator("[name=code]").fill(code);
    await page.getByRole("button", { name: "確認兌換" }).click();
    await expect(page.locator(".kid-notice")).toBeVisible();
    await go("licenses");
    await expect(page.getByText(/測試碼/)).toBeVisible();
    await shot("member-license");
    await go("beta");
    await page
      .locator(".kid-item")
      .filter({ hasText: "跨平台封測" })
      .getByRole("button")
      .click();
    await expect(page.getByText(/跨平台封測 · 待審核/)).toBeVisible();
    await shot("member-beta");
    for (const path of [
      "products",
      "subscriptions",
      "devices",
      "downloads",
      "notifications",
      "redeem",
      "licenses",
      "beta",
      "",
    ]) {
      await go(path);
      for (const width of [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          path + width,
        ).toBe(true);
      }
    }
    await expect(page.locator(".kid-benefits")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await shot("member-mobile");
    await page.locator(".kid-sections").selectOption("subscriptions");
    await expect(page).toHaveURL(/account\/subscriptions$/);
    await go("");
    await expect(page.locator(".kid-benefits")).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 900 });
    await shot("member-home");
  } finally {
    await c.end();
  }
});
