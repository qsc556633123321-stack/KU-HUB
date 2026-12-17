import { expect, test } from "@playwright/test";
import { createHash, randomBytes } from "node:crypto";
import { adminCode, loginAdmin } from "./login-admin";
test("Admin MFA enrollment, one-use recovery, regeneration and own-session revocation", async ({
  request,
  baseURL,
}) => {
  const {
    KUHUB_E2E_OWNER_EMAIL: owner,
    KUHUB_E2E_OWNER_PASSWORD: pwd,
    QUALITY_DATABASE_URL: db,
  } = process.env;
  if (!owner || !pwd || !db || !baseURL) {
    test.skip();
    return;
  }
  const origin = new URL(baseURL).origin;
  const headers = (cookie: string) => ({
    Origin: origin,
    "X-CSRF-Token": createHash("sha256")
      .update("kuhub-admin-csrf:" + cookie.split(";")[0].split("=")[1])
      .digest("hex"),
  });
  const root = await loginAdmin(request, origin, owner, pwd);
  expect(root.status()).toBe(200);
  const email = randomBytes(8).toString("hex") + "@example.test",
    password = randomBytes(18).toString("hex");
  const created = await request.post("/api/admin/admins", {
    headers: headers(root.headers()["set-cookie"]),
    data: { email, password, role: "admin", name: "QA MFA" },
  });
  expect(created.ok()).toBeTruthy();
  const post = (code?: string) =>
    request.post("/api/admin/login", {
      headers: { Origin: origin },
      data: { email, password, code },
    });
  const setup = await post();
  expect(setup.status()).toBe(202);
  expect(setup.headers()["set-cookie"]).toBeUndefined();
  const code = await adminCode(email);
  const activated = await post(code);
  expect(activated.status()).toBe(200);
  const codes = (await activated.json()).data.codes;
  expect(codes.length).toBeGreaterThan(1);
  expect((await post(code)).status()).toBe(401);
  const action = (data: object) =>
    request.post("/api/admin/security", {
      headers: headers(activated.headers()["set-cookie"]),
      data: { reason: "QA security", confirm: "on", password, ...data },
    });
  const reset = await action({ code: codes[0] });
  expect(reset.status()).toBe(200);
  expect((await post(codes[1])).status()).toBe(401);
  const next = (await reset.json()).codes[0];
  const renewed = await post(next);
  expect(renewed.status()).toBe(200);
  expect((await post(next)).status()).toBe(401);
  const { Client } = await import("pg");
  const client = new Client({ connectionString: db });
  await client.connect();
  try {
    const row = (
      await client.query("select id from sessions where token_hash=$1", [
        createHash("sha256")
          .update(renewed.headers()["set-cookie"].split(";")[0].split("=")[1])
          .digest("hex"),
      ])
    ).rows[0];
    const revoked = await request.post("/api/admin/security", {
      headers: headers(renewed.headers()["set-cookie"]),
      data: { reason: "QA revoke", confirm: "on", password, id: row.id },
    });
    expect(revoked.status()).toBe(200);
    expect((await request.get("/api/admin/products")).status()).toBe(401);
  } finally {
    await client.end();
  }
});
