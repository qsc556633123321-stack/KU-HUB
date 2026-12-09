import { expect, test } from "@playwright/test";

test("navigation, all legacy project IDs and verified EventFlow product", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "專案", exact: true }).first()).toBeVisible();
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

for (const width of [320, 390, 768, 1024, 1440]) {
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
