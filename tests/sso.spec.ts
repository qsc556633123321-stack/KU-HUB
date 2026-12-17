import {productScenarios} from './product-scenarios'
import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { Client } from "pg";
test("Two independent OIDC products, linking and selective revocation", async ({
  page,
  baseURL,
}) => {
  test.skip(!process.env.KU_MAILBOX);
  test.setTimeout(90000);
  const origin = baseURL!,
    issuer = process.env.KU_ISSUER!;
  const a = "http://a.localhost:32302/",
    b = "http://b.localhost:32303/";
  const req = page.request;
  const shot = async (name: string) => {
    await page.screenshot({
      path: "docs/blueprint/v4.2.1/screenshots/" + name + ".png",
      fullPage: true,
    });
  };
  const password = randomBytes(20).toString("hex"),
    username = "tester" + randomBytes(4).toString("hex"),
    email = username + "@example.test";
  const post = async (action: string, data: object) => {
    const r = await req.post("/api/member?action=" + action, {
      headers: { origin },
      data,
    });
    expect(r.ok()).toBeTruthy();
  };
  await post("register", {
    username,
    email,
    password,
    confirm: password,
    terms: true,
    privacy: true,
    displayName: "星野",
  });
  const mails = await (
    await fetch(process.env.KU_MAILBOX + "/messages")
  ).json();
  await post("verify", {
    token: mails
      .find((m: { email: string }) => m.email === email)
      .url.split("#token=")[1],
  });
  await post("login", { identifier: username, password });
  const discovery = await (
    await fetch(issuer + "/.well-known/openid-configuration")
  ).json();
  expect(discovery.issuer).toBe(issuer);
  const q = new URLSearchParams({
    client_id: "demo-a",
    redirect_uri: a + "callback",
    response_type: "code",
    scope: "openid",
    nonce: "sample",
    state: "sample",
  });
  const bad = async () =>
    expect(
      (
        await fetch(discovery.authorization_endpoint + "?" + q, {
          redirect: "manual",
        })
      ).status,
    ).toBe(400);
  await bad();
  q.set("code_challenge", "a".repeat(43));
  q.set("code_challenge_method", "S256");
  q.set("redirect_uri", a + "callback/other");
  await bad();
  await page.goto(a);
  await page.locator("summary").click();
  await page.locator("[name=name]").fill("localuser");
  await page.locator("[name=password]").fill(randomBytes(20).toString("hex"));
  await page.getByRole("button").click();
  await expect(page.getByText(/已驗證產品/)).toBeVisible();
  for (const [url, name] of [
    [a, "a"],
    [b, "b"],
  ]) {
    await page.goto(url);
    await page.getByText("使用 KU ID 登入").click();
    await expect(page.locator("h1")).toContainText("允許");
    if (name === "a") await shot("consent");
    await page.getByText("允許授權").click();
    await expect(page.locator("h2")).toContainText("星野");
    await shot("product-" + name);
  }
  await productScenarios(page,email);
  await page.goto(a);
  await page.getByText("連結既有產品帳號").click();
  await expect(
    page
      .locator("summary")
      .getByText("綁定", { exact: true })
      .or(page.locator("summary").filter({ hasText: /^綁定$/ }))
      .first(),
  ).toBeVisible();
  await shot("connections");
  const confirm = async (label: string) => {
    await page
      .locator("summary")
      .filter({ hasText: new RegExp("^" + label + "$") })
      .first()
      .click();
    await page.locator("input[name=password]:visible").first().fill(password);
    await page
      .getByRole("button", { name: "確認" + label, exact: true })
      .first()
      .click();
  };
  await confirm("綁定");
  await expect(page.getByText("解除綁定", { exact: true })).toBeVisible();
  const get = async () => await (await req.get("/api/connections")).json();
  const { links, grants } = await get();
  const product = await page.context().newPage();
  await product.goto(a);
  await expect(product.getByText("產品帳號 localuser")).toBeVisible();
  await product.close();
  expect(links).toHaveLength(1);
  expect(grants).toHaveLength(2);
  const connection = (data: object) =>
    req.post("/api/connections", {
      headers: { origin },
      data: { ...data, password },
    });
  const db = new Client({ connectionString: process.env.QUALITY_DATABASE_URL });
  await db.connect();
  try {
    await db.query("update ku_links set fallback=false where id=$1", [
      links[0].id,
    ]);
    expect(
      (await connection({ action: "unlink", id: links[0].id })).status(),
    ).toBe(409);
    await db.query("update ku_links set fallback=true where id=$1", [
      links[0].id,
    ]);
    await db.query("update ku_links set local_id='missing' where id=$1",[links[0].id])
    expect((await connection({action:"unlink",id:links[0].id})).status()).toBe(409)
    await db.query("update ku_links set local_id='localuser' where id=$1",[links[0].id])
    await confirm("解除綁定");
    await expect.poll(async () => (await get()).links.length).toBe(0);
    await page.goto("/account/authorized-apps");
    const item = page
      .locator(".kid-item")
      .filter({ hasText: "Demo Product A" });
    await item.locator("summary").click();
    await item.locator("input[name=password]").fill(password);
    await item.getByRole("button", { name: "確認撤銷授權" }).click();
    await expect(item).toHaveCount(0);
    expect((await page.goto(a))?.status()).toBe(401);
    await page.goto(b);
    await expect(page.locator("h2")).toContainText("星野");
    await post("logout", {});
    await page.reload();
    await expect(page.locator("h2")).toContainText("星野");
    await page.getByText("登出此產品").click();
    await page.getByText("使用 KU ID 登入").click();
    await expect(page).toHaveURL(/account\/login/);
    await page.locator("input[name=identifier]").fill(username);
    await page.locator("input[name=password]").fill(password);
    await page.getByRole("button", { name: "登入", exact: true }).click();
    await page.getByText("允許授權").click({ timeout: 8000 });
    await expect(page.locator("h2")).toContainText("星野");
    await db.query("update ku_clients set enabled=false where id='demo-a'");
    q.set("redirect_uri", a + "callback");
    await bad();
  } finally {
    await db.end();
  }
});
