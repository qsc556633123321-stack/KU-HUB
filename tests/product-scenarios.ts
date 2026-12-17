import { expect, type Page } from "@playwright/test";
import {
  randomUUID,
  createHash,
  createPrivateKey,
  createPublicKey,
  verify,
} from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Client } from "pg";
import { admin } from "../src/access/engine";
import { closeDb } from "../src/platform/db";
export async function productScenarios(page: Page, email: string) {
  const db = new Client({ connectionString: process.env.QUALITY_DATABASE_URL });
  if (
    !process.env.QUALITY_DATABASE_URL?.includes("/kuhub_qa_") ||
    process.env.DATABASE_URL !== process.env.QUALITY_DATABASE_URL
  )
    throw Error();
  await db.connect();
  const req = page.request;
  const origin = process.env.KU_ORIGIN!;
  const a = "demo-a",
    b = "demo-b";
  const {
    rows: [{ id: member }],
  } = await db.query("select id from members where email=$1", [email]);
  const actor = (await db.query("select id from admins where role='owner'"))
    .rows[0].id;
  const manage = (product: string, action: string, data: object) =>
    admin(action, { product, reason: "QA matrix", ...data }, actor) as Promise<{
      id: string;
    }>;
  const feature = (product: string, key: string, mode: string, extra = {}) =>
    manage(product, "feature", {
      key,
      name: key,
      mode,
      development: "ready",
      testing: "passed",
      deployment: "live",
      publication: "public",
      ...extra,
    });
  const visible = async (p: string) =>
    (
      await (await req.get("/api/v1/products/" + p + "/features")).json()
    ).data.map((v: { key: string }) => v.key);
  const execute = async (key: string) =>
    (
      await req.post("/api/v1/products/demo-a/execute", {
        headers: { origin },
        data: { key },
      })
    ).status();
  const apply = async (product: string, program: string) =>
    (
      await (
        await req.post("/api/v1/beta/apply", {
          headers: { origin },
          data: { product, program },
        })
      ).json()
    ).data.id;
  const shot = async (n: string) =>
    page.screenshot({
      path: "docs/blueprint/v4.2.1/screenshots/" + n + ".png",
      fullPage: true,
    });
  try {
    for (const p of [a, b]) {
      await feature(p, "basic", "public");
      await feature(p, "advanced", "plan");
    }
    expect(await visible(a)).toEqual(["basic"]);
    const { id: plan } = await manage(a, "plan", {
      key: "pro",
      name: "QA Pro",
      features: ["advanced"],
      period: "lifetime",
      deviceLimit: 0,
    });
    await manage(a, "grant", { plan, member });
    expect(await visible(a)).toContain("advanced");
    expect(await visible(b)).toEqual(["basic"]);
    await page.goto("http://a.localhost:32302/");
    await expect(page.getByText(/advanced/)).toBeVisible();
    await shot("sdk-pro");
    await page.goto("http://b.localhost:32303/");
    await expect(page.getByText(/basic/)).toBeVisible();
    await expect(page.getByText(/advanced/)).toHaveCount(0);
    await shot("sdk-free");
    for (const p of [a, b]) {
      const config = {
        name: "QA " + p,
        status: "recruiting",
        channel: "beta",
        platforms: p === a ? ["web"] : ["windows", "android"],
        public: true,
        capacity: 5,
      };
      const { id: program } = await manage(p, "program", config);
      if (p === a)
        await feature(a, "unlisted", "beta", {
          program,
          publication: "private",
        });
      const application = await apply(p, program);
      expect(await visible(a)).not.toContain("unlisted");
      await manage(p, "review", { ids: [application], status: "approved" });
      await manage(p, "program", { ...config, id: program, status: "active" });
      if (p === a) {
        expect(await visible(a)).toContain("unlisted");
        expect(await execute("unlisted")).toBe(200);
      } else {
        await db.query(
          "insert into projects(id,content,status) values($1,'{}','published')",
          [b],
        );
        const {
          rows: [release],
        } = await db.query(
          "insert into releases(project_id,version,channel,status,published_at) values($1,'1.0.0-beta.1','beta','published',now()) returning id",
          [b],
        );
        await db.query(
          "insert into access_releases(release_id,product,program) values($1,$2,$3)",
          [release.id, b, program],
        );
        const other = await page.context().browser()!.newContext();
        try {
          const username = "other" + randomUUID().slice(0, 8),
            password = randomUUID(),
            email = username + "@example.test";
          const post = async (action: string, data: object) =>
            expect(
              (
                await other.request.post(
                  origin + "/api/member?action=" + action,
                  { headers: { origin }, data },
                )
              ).ok(),
            ).toBeTruthy();
          await post("register", {
            username,
            password,
            email,
            confirm: password,
            terms: true,
            privacy: true,
            displayName: "QA Other",
          });
          const mail = (
            await (await fetch(process.env.KU_MAILBOX + "/messages")).json()
          ).find((m: { email: string }) => m.email === email);
          await post("verify", { token: mail.url.split("#token=")[1] });
          await post("login", { identifier: username, password });
          expect(
            (await other.request.get(origin + "/api/v1/me")).status(),
          ).toBe(200);
          for (const platform of config.platforms) {
            const key = randomUUID(),
              bytes = Buffer.from("QA transport fixture " + platform);
            await writeFile(
              resolve(process.env.KUHUB_STORAGE_DIR!, key),
              bytes,
            );
            const {
              rows: [artifact],
            } = await db.query(
              "insert into artifacts(release_id,file_name,storage_key,size,sha256,mime_type,platform,architecture) values($1,$2,$3,$4,$5,'application/octet-stream',$6,'arm64') returning id",
              [
                release.id,
                platform + ".bin",
                key,
                bytes.length,
                createHash("sha256").update(bytes).digest("hex"),
                platform,
              ],
            );
            const url = origin + "/api/v1/downloads/" + artifact.id;
            expect((await fetch(url)).status).toBe(404);
            expect((await other.request.get(url)).status()).toBe(404);
            const r = await req.get(url);
            expect(r.status()).toBe(200);
            expect(await r.body()).toEqual(bytes);
            const { data } = await (
              await req.get(
                "/api/v1/products/demo-b/latest?channel=beta&platform=" +
                  platform,
              )
            ).json();
            const pub = createPublicKey(
              createPrivateKey({
                key: Buffer.from(process.env.KU_MANIFEST_KEY!, "base64"),
                type: "pkcs8",
                format: "der",
              }),
            );
            expect(
              verify(
                null,
                Buffer.from(data.manifest.payload, "base64url"),
                pub,
                Buffer.from(data.manifest.signature, "base64url"),
              ),
            ).toBe(true);
          }
          await page.goto(origin + "/account/downloads");
          await expect(page.getByText(/android/i).first()).toBeVisible();
          await shot("approved-downloads");
        } finally {
          await other.close();
        }
      }
      await manage(p, "review", { ids: [application], status: "revoked" });
      if (p === b) {
        const files = (
          await db.query(
            "select id from artifacts where file_name like '%.bin'",
          )
        ).rows;
        expect(files).toHaveLength(2);
        for (const file of files)
          expect((await req.get("/api/v1/downloads/" + file.id)).status()).toBe(
            404,
          );
      }
      expect(await visible(a)).not.toContain("unlisted");
      expect(await execute("unlisted")).toBe(403);
    }
    await feature(a, "advanced", "plan", { emergency: true });
    expect(await execute("advanced")).toBe(403);
  } finally {
    await db.end();
    await closeDb();
  }
}
