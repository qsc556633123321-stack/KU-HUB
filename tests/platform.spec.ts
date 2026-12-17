import {adminCode,loginAdmin} from "./login-admin";
import { createHash, randomBytes } from "node:crypto";
import sharp from "sharp";
import { expect, test, type APIResponse } from "@playwright/test";

test("navigation, all legacy project IDs and verified EventFlow product", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "專案", exact: true }).first()).toBeVisible();
  await page.screenshot({path:"docs/blueprint/v4.2.1/screenshots/home.png",fullPage:true});
  const inventory = await request.get("/api/v1/projects");
  expect(inventory.ok()).toBeTruthy();
  const { data: projects } = await inventory.json() as { data: { id: string; name: string }[] };
  expect(projects).toHaveLength(10);
  for (const { id } of projects) {
    const legacy = await request.get(`/project.html?id=${id}`, { maxRedirects: 0 });
    expect(legacy.status()).toBe(308);
    expect(legacy.headers().location).toBe(`/projects/${id}`);
    expect((await request.get(`/projects/${id}`)).ok()).toBeTruthy();
  }
  const unsafe = await request.get("/project.html?id=https%3A%2F%2Fexample.org", { maxRedirects: 0 });
  expect(unsafe.headers().location).toBe("/projects");
  await page.goto("/products/eventflow");
  await expect(page.getByRole("heading", { name: "EventFlow", exact: true })).toBeVisible();
  await expect(page.getByText("V3.0.0", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "開啟正式產品" })).toHaveAttribute("href", "https://eventflow.kuhub.net/");
  await page.goto("/products/ku-ai");
  await expect(page.getByRole("link", { name: "開啟 KU AI 工作台" })).toBeVisible();
});

test("directory filters, ready states and no unsupported assistant writes", async ({ page, request }) => {
  await page.goto("/projects");
  await expect(page.getByRole("status").filter({ hasText: "共 10 項" })).toBeVisible();
  await page.getByLabel("搜尋").fill("SQLite");
  await page.getByRole("button", { name: "套用篩選" }).click();
  await expect(page.getByRole("status").filter({ hasText: "共 1 項" })).toBeVisible();
  await expect(page.getByRole("link", { name: "EventFlow", exact: true })).toBeVisible();
  await page.goto("/projects?category=Bot&sort=name");
  await expect(page.getByRole("status").filter({ hasText: "共 2 項" })).toBeVisible();
  await page.goto("/projects?q=some-absent-query");
  await expect(page.getByText("找不到符合條件的項目。", { exact: false })).toBeVisible();
  await page.goto("/assistant");
  await expect(page.getByRole("button", { name: "傳送" })).toBeDisabled();
  expect((await request.get("/api/v1/assistant/status")).ok()).toBeTruthy();
  expect((await request.post("/api/v1/assistant/chat", { data: { message: "hello" } })).status()).toBe(405);
});

for (const width of [320, 390, 768, 1024, 1440, 1920]) {
  test(`responsive browser routes at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    for (const route of ["/", "/products", "/projects", "/projects/eventflow", "/labs", "/updates", "/status", "/assistant"]) {
      expect((await page.goto(route))?.ok()).toBeTruthy();
      const geometry = await page.evaluate(() => ({ body: document.documentElement.scrollWidth, viewport: innerWidth }));
      expect(geometry.body, `${route} viewport`).toBeLessThanOrEqual(geometry.viewport);
    }
    expect(errors).toEqual([]);
    if (process.env.KUHUB_E2E_SCREENSHOTS && (width === 390 || width === 1440)) {
      await page.goto("/");
      await page.screenshot({ path: `test-results/home-${width}.png` });
    }
  });
}

test("keyboard closes the global assistant and theme preference persists", async ({ page }) => {
  await page.goto("/projects/eventflow?private=example");
  await page.getByRole("button", { name: "助理", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("eventflow", { exact: true })).toBeVisible();
  await expect(dialog.getByText("private=example")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByRole("button", { name: "切換亮色與暗色主題" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
const ownerEmail = process.env.KUHUB_E2E_OWNER_EMAIL;
const ownerPassword = process.env.KUHUB_E2E_OWNER_PASSWORD;

async function idFrom(response: APIResponse) {
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json() as { data: { id: string } }).data.id;
}

test("PostgreSQL admin, publishing, client releases and audit lifecycle", async ({ request, page, playwright, baseURL }) => {
  test.skip(!ownerEmail || !ownerPassword || !baseURL, "Requires a disposable PostgreSQL preview and owner credentials");
  test.setTimeout(90000);
  const origin = new URL(baseURL!).origin;
  const run = randomBytes(5).toString("hex");
  const slug = `qa-v41-${run}`;
  const draft = { id: slug, name: `QA Product ${run}`, description: "Publishing validation", category: "Web App" };
  const plainHeaders = { Origin: origin };

  async function login(email: string, password: string) {
    const client = await playwright.request.newContext({ baseURL });
    const response = await loginAdmin(client,origin,email,password);
    expect(response.status()).toBe(200);
    const cookie = response.headers()["set-cookie"];
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    const pair = cookie.split(";")[0];
    const token = pair.slice(pair.indexOf("=") + 1);
    const csrf = createHash("sha256").update(`kuhub-admin-csrf:${token}`).digest("hex");
    return { client, headers: { ...plainHeaders, Cookie: pair, "X-CSRF-Token": csrf } };
  }

  expect((await request.get("/api/ready")).status()).toBe(200);
  expect((await request.get("/api/admin/products")).status()).toBe(401);
  expect((await request.post("/api/admin/login", { data: {} })).status()).toBe(403);
  await page.goto("/admin/login");
  await expect(page.locator('input[name="email"]')).toBeVisible();
  await page.locator('input[name="email"]').fill(ownerEmail!);
  await page.locator('input[name="password"]').fill(ownerPassword!);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page.locator('input[name=code]')).toBeVisible()
  await page.locator('input[name=code]').fill(await adminCode(ownerEmail!))
  await page.getByRole("button", {name:"登入",exact:true}).click()
  await page.waitForFunction(()=>location.pathname==="/admin"||!!document.querySelector(".admin-form + code,code"))
  if(await page.getByText("已保存，繼續").isVisible())await page.getByText("已保存，繼續").click()
  await expect(page).toHaveURL(/\/admin$/);
  if (process.env.KUHUB_E2E_SCREENSHOTS) {
    await page.screenshot({ path: "test-results/admin-dashboard.png" });
  }
  const owner = await login(ownerEmail!, ownerPassword!);
  const editorEmail = `qa-editor-${run}@example.test`;
  const editorPassword = randomBytes(24).toString("hex");
  const post = (path: string, data: unknown) => owner.client.post(`/api/admin/${path}`, { headers: owner.headers, data });
  const editorId = await idFrom(await post("admins", { email: editorEmail, password: editorPassword, name: "QA editor", role: "editor" }));
  const editor = await login(editorEmail, editorPassword);
  const editorPost = (path: string, data: unknown) => editor.client.post(`/api/admin/${path}`, { headers: editor.headers, data });
  let announcementId = "";
  let productCreated = false;
  let mediaId = "";
  try {
    expect((await owner.client.post("/api/admin/products", {
      headers: { ...owner.headers, "X-CSRF-Token": "" }, data: { action: "save", data: draft },
    })).status()).toBe(403);
    expect((await owner.client.post("/api/admin/products", {
      headers: { ...owner.headers, Origin: "https://example.test" }, data: { action: "save", data: draft },
    })).status()).toBe(403);
    expect((await editorPost("admins", { name: "QA restricted", role: "viewer" })).status()).toBe(403);
    const cover = await sharp({ create: { width: 3, height: 2, channels: 3, background: "#445566" } }).png().toBuffer();
    mediaId = await idFrom(await owner.client.post("/api/admin/media?name=cover.png&alt=QA+cover", {
      headers: { ...owner.headers, "Content-Type": "image/png" }, data: cover,
    }));
    expect((await request.get(`/api/files/${mediaId}?preview=1`)).status()).toBe(404);
    expect((await owner.client.get(`/api/files/${mediaId}?preview=1`, { headers: owner.headers })).status()).toBe(200);
    await idFrom(await post(`media/${mediaId}`, { action: "publish" }));
    const publicCover = await request.get(`/api/files/${mediaId}`);
    expect(publicCover.status()).toBe(200);
    expect(publicCover.headers()["content-type"]).toBe("image/png");
    expect(await idFrom(await editorPost("products", { action: "save", data: { ...draft, mediaId } }))).toBe(slug);
    productCreated = true;
    expect((await post("products", { action:"save", data:{...draft, name:"Duplicate must fail"} })).status()).toBe(409);
    expect((await request.get(`/api/v1/products/${slug}`)).status()).toBe(404);
    const publicDraftPage = await request.get(`/products/${slug}`);
    expect(await publicDraftPage.text()).not.toContain(draft.name);
    expect((await editorPost(`products/${slug}`, { action: "publish" })).status()).toBe(403);
    expect(await idFrom(await post(`products/${slug}`, { action: "publish" }))).toBe(slug);
    await idFrom(await post("homepage/hero", {action:"save", data:{enabled:true,sortOrder:0,title:"探索 KUHUB",productIds:[slug]}}));
    await page.goto("/");
    await expect(page.getByRole("heading", {name:draft.name,exact:true}).first()).toBeVisible();
    await page.goto(`/products/${slug}`);
    await expect(page.getByRole("heading", { name: draft.name, exact: true })).toBeVisible();

    const stable = { projectId: slug, version: "1.2.0", channel: "stable", minimumSupportedVersion: "1.1.0" };
    const beta = { projectId: slug, version: "1.3.0-beta.1", channel: "beta" };
    const stableId = await idFrom(await post("releases", stable));
    const betaId = await idFrom(await post("releases", beta));
    const archive = Buffer.from(
      "UEsDBBQAAAAIAIaEkV09xOvYEAAAAAgAAAALAAAAZml4dHVyZS50eHTyDvUIdVIIdAQAAAD//wMAUEsBAhQAFAAAAAgAhoSRXT3E69gQAAAACAAAAAsAAAAAAAAAAAAAAAAAAAAAAGZpeHR1cmUudHh0UEsFBgAAAAABAAEAOQAAADkAAAAAAA==",
      "base64",
    );
    const artifactQuery = new URLSearchParams({ releaseId: stableId, platform: "windows", architecture: "x64", name: "fixture.zip" });
    const storedWindows = await idFrom(await owner.client.post(`/api/admin/artifacts?${artifactQuery}`, {
      headers: { ...owner.headers, "Content-Type": "application/zip" }, data: archive,
    }));
    expect((await request.get(`/api/v1/downloads/${storedWindows}`)).status()).toBe(404);
    const external = "https://example.test/windows";
    const windows = await idFrom(await post("artifacts/external", { releaseId: stableId, platform: "windows", architecture: "x64", name: "Windows client", url: external }));
    const android = await idFrom(await post("artifacts/external", { releaseId: betaId, platform: "android", architecture: "arm64", name: "Android client", url: "https://example.test/android" }));
    expect((await request.get(`/api/v1/downloads/${windows}`, { maxRedirects: 0 })).status()).toBe(404);
    await idFrom(await post(`releases/${stableId}`, { ...stable, action: "publish" }));
    await idFrom(await post(`releases/${betaId}`, { ...beta, action: "publish" }));
    const download = await request.get(`/api/v1/downloads/${windows}`, { maxRedirects: 0 });
    expect(download.status()).toBe(302);
    expect(download.headers().location).toBe(external);
    const storedDownload = await request.get(`/api/v1/downloads/${storedWindows}`);
    expect(storedDownload.status()).toBe(200);
    expect(storedDownload.headers()["content-disposition"]).toContain("fixture.zip");
    expect(storedDownload.headers()["x-checksum-sha256"]).toBe(createHash("sha256").update(archive).digest("hex"));
    expect(await storedDownload.body()).toEqual(archive);
    expect((await request.get(`/api/v1/downloads/${android}`, { maxRedirects: 0 })).status()).toBe(404);
    const latest = await request.get(`/api/v1/products/${slug}/latest?platform=windows&architecture=x64&currentVersion=1.0.0`);
    expect(latest.ok()).toBeTruthy();
    expect((await latest.json()).data).toMatchObject({ version: "1.2.0", updateAvailable: true, updateRequired: true });
    const betaList = await request.get(`/api/v1/products/${slug}/releases?channel=beta&platform=android`);
    expect((await betaList.json()).data).toEqual([]);
    await idFrom(await post(`releases/${stableId}`, { ...stable, action: "withdraw" }));
    expect((await request.get(`/api/v1/downloads/${storedWindows}`)).status()).toBe(404);
    expect((await request.get(`/api/v1/downloads/${windows}`, { maxRedirects: 0 })).status()).toBe(404);
    await idFrom(await post(`releases/${betaId}`, { ...beta, action: "withdraw" }));

    const announcement = { title: `QA announcement ${run}`, body: "Publication validation", projectId: slug };
    announcementId = await idFrom(await post("announcements", { action: "save", data: announcement }));
    await page.goto("/updates");
    await expect(page.getByText(announcement.title, { exact: true })).toHaveCount(0);
    await idFrom(await post(`announcements/${announcementId}`, { action: "publish" }));
    await page.reload();
    await expect(page.getByText(announcement.title, { exact: true }).first()).toBeVisible();
    const revised = {...announcement,title:`${announcement.title} edited`};
    await idFrom(await post(`announcements/${announcementId}`,{action:"save",data:revised}));
    await page.reload();
    await expect(page.getByText(revised.title,{exact:true}).first()).toBeVisible();
    await idFrom(await post(`announcements/${announcementId}`,{action:"draft"}));
    await page.reload();
    await expect(page.getByText(revised.title,{exact:true})).toHaveCount(0);
    const audit = await owner.client.get("/api/admin/audit", { headers: owner.headers });
    expect(audit.ok()).toBeTruthy();
    expect(JSON.stringify(await audit.json())).toContain(slug);
  } finally {
    if (announcementId) await post(`announcements/${announcementId}`, { action: "trash" });
    if (productCreated) await post(`products/${slug}`, { action: "trash" });
    if (mediaId) await post(`media/${mediaId}`, { action: "archive" });
    await post(`admins/${editorId}`, { name: "QA editor", role: "editor", enabled: false });
    await editor.client.dispose();
    const logout = await post("logout", {});
    expect(logout.status()).toBe(200);
    expect((await owner.client.get("/api/admin/products", { headers: owner.headers })).status()).toBe(401);
    await owner.client.dispose();
  }
});
