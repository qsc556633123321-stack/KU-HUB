import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { TOTP } from "otpauth";
import { Client } from "pg";
import { open } from "../src/identity/grants";

test("KU ID registration, responsive account, recovery and MFA", async ({
  page,
}) => {
  test.skip(!process.env.KU_MAILBOX, "Requires isolated KU ID mail");
  test.setTimeout(120000);
  const name = "demo" + randomBytes(4).toString("hex");
  const email = name + "@example.test";
  let password = "a!" + randomBytes(3).toString("hex");
  const field = (n: string) => page.locator('input[name="' + n + '"]:visible');
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const go = async (path: string) => {
    await page.goto("/account" + path);
    await expect(page.locator(".kid h1")).toBeVisible();
  };
  const shot = async (name: string) => {
    if (process.env.KUHUB_E2E_SCREENSHOTS)
      await page.screenshot({
        fullPage: true,
        path: "docs/blueprint/v4.2.1/screenshots/" + name + ".png",
        mask: [page.locator('img[alt*="QR"]')],
      });
  };
  const widths = async () => {
    for (const width of [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        String(width),
      ).toBe(true);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  };
  const link = async (path: string) => {
    const messages = await (
      await fetch(process.env.KU_MAILBOX + "/messages")
    ).json();
    const mail = messages.find(
      (m: { email: string; url?: string }) =>
        m.email === email && m.url?.includes("/account/" + path + "#"),
    );
    if (!mail) throw Error("Expected local message");
    await page.goto(mail.url);
  };
  const signIn = async () => {
    await field("identifier").fill(name);
    await field("password").fill(password);
    await click("登入");
  };
  await go("/register");
  await widths();
  await shot("register");
  await click("產生隨機密碼");
  const generated = await field("password").inputValue();
  expect(generated).toMatch(/^[a-f0-9]{32}$/);
  await expect(field("confirm")).toHaveValue(generated);
  await expect(page.getByText(/已填入兩欄/)).toBeVisible();
  await field("password").fill("seabird");
  await expect(page.getByText("還差 1 個字元")).toBeVisible();
  await expect(page.getByText("兩次輸入的密碼不一致")).toBeVisible();
  await field("password").fill("12345678");
  await expect(page.getByText(/容易猜到/)).toBeVisible();
  await field("password").fill("seabirds");
  await expect(page.getByText("符合密碼規則")).toBeVisible();
  await field("username").fill(name);
  await field("email").fill(email);
  await field("displayName").fill("晨安");
  await field("password").fill(password);
  await field("confirm").fill(password);
  await field("terms").check();
  await field("privacy").check();
  await click("建立 KU ID");
  await expect(page.locator(".kid-notice")).toBeVisible();
  await link("verify");
  await shot("verify");
  await click("驗證 Email");
  await expect(page.locator(".kid-notice")).toBeVisible();
  await go("/login?returnTo=//example.test");
  await widths();
  await shot("login");
  await field("identifier").focus();
  await page.keyboard.press("Tab");
  await expect(field("password")).toBeFocused();
  await field("identifier").fill(name);
  await field("password").fill("not-the-real-password");
  await click("登入");
  await expect(page.locator(".kid-error")).toBeVisible();
  await signIn();
  await expect(page.locator(".kid h1")).toHaveText("歡迎使用 KU ID");
  await go("");
  await expect(page.locator(".kid-stats")).not.toContainText("—");
  await widths();
  await shot("account");
  await page.emulateMedia({ colorScheme: "dark" });
  await shot("account-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("account-mobile");
  for (const path of [
    "/profile",
    "/sessions",
    "/activity",
    "/privacy",
    "/authorized-apps",
    "/connections",
    "/security",
  ]) {
    await go(path);
    await widths();
  }
  await shot("security");
  const change = page.locator("details").filter({ has: page.locator('input[name="newPassword"]') });
  await change.locator("summary").click();
  await change.locator('input[name="password"]').fill(password);
  password = "c!" + randomBytes(3).toString("hex");
  await field("newPassword").fill(password);
  await field("confirm").fill(password);
  await click("確認修改密碼");
  await page.waitForURL("**/account/login");
  await signIn();
  await expect(page.locator(".kid-stats")).toBeVisible();
  await go("/forgot");
  await field("email").fill(email);
  await click("寄送連結");
  await expect(page.locator(".kid-notice")).toBeVisible();
  await link("reset");
  password = "b!" + randomBytes(3).toString("hex");
  await field("password").fill(password);
  await field("confirm").fill(password);
  await click("重設密碼");
  await expect(page.locator(".kid-notice")).toBeVisible();
  await page.goto("/account/security");
  await signIn();
  await expect(page.locator(".kid h1")).toHaveText("安全中心");
  await field("password").fill(password);
  await click("設定驗證器");
  await expect(page.locator('img[alt*="QR"]')).toBeVisible();
  await shot("mfa");
  const db = new Client({ connectionString: process.env.QUALITY_DATABASE_URL });
  await db.connect();
  try {
    const {
      rows: [u],
    } = await db.query("select id,setup_secret from members where email=$1", [
      email,
    ]);
    const totp = new TOTP({ secret: open(u.setup_secret, u.id) });
    await field("password").fill(password);
    await field("code").fill(totp.generate());
    await click("啟用雙重驗證");
  } finally {
    await db.end();
  }
  const code = await page.locator(".kid-codes code").first().innerText();
  await click("已安全保存，繼續");
  await signIn();
  await field("code").fill(code);
  await click("驗證並登入");
  await expect(page.locator(".kid-stats")).toContainText("已啟用");
  await click("登出");
  await expect(page.locator(".kid h1")).toHaveText("登入");
});
