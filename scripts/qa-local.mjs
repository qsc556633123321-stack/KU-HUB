import { identityEnv, startId } from "./local-id.mjs";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import pg from "pg";

const fresh = process.env.KU_QA_PREVIEW !== "legacy";
process.loadEnvFile(
  fresh ? ".kuhub-preview/runtime42.env" : ".kuhub-preview/runtime.env",
);
const source = new URL(process.env.DATABASE_URL);
assert.equal(source.host, fresh ? "127.0.0.1:55445" : "127.0.0.1:55441");
assert.equal(source.username, "kuhub");
const database = `kuhub_qa_${randomBytes(8).toString("hex")}`;
const port = 32142;
const origin = `http://127.0.0.1:${port}`;
const databaseAdmin = new pg.Client({ connectionString: source.href });
await databaseAdmin.connect();
source.pathname = "/" + database;
const parent = resolve(".kuhub-preview");
await mkdir(parent, { recursive: true });
const storage = await mkdtemp(resolve(parent, "qa-media-"));
const env = {
  ...process.env,
  ...identityEnv(origin, true),
  DATABASE_URL: source.href,
  QUALITY_DATABASE_URL: source.href,
  KUHUB_STORAGE_DIR: storage,
  KUHUB_STORAGE_PROVIDER: "local",
  APP_ORIGIN: origin,
  KUHUB_ADMIN_ORIGIN: origin,
  PORT: String(port),
  KUHUB_E2E_BASE_URL: origin,
  KUHUB_E2E_OWNER_EMAIL: "owner@kuhub.test",
  KUHUB_E2E_OWNER_PASSWORD: randomBytes(24).toString("hex"),
  PLAYWRIGHT_CHANNEL:
    process.env.PLAYWRIGHT_CHANNEL ||
    (process.platform === "win32" ? "msedge" : ""),
  KUHUB_E2E_SCREENSHOTS: "1",
  NEXT_TELEMETRY_DISABLED: "1",
};
let server, stopId;
let created = false;
function execute(script, args = [], input) {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      env,
      stdio: [input ? "pipe" : "ignore", "inherit", "inherit"],
    });
    if (input) child.stdin.end(input);
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 ? done() : reject(new Error("QA step failed")),
    );
  });
}
const tsx = "node_modules/tsx/dist/cli.mjs";
try {
  await databaseAdmin.query(`CREATE DATABASE ${database}`);
  created = true;
  await execute(tsx, ["scripts/migrate.ts"]);
  await execute(tsx, ["scripts/migrate.ts"]);
  await execute(tsx, ["scripts/import-catalog.ts"]);
  await execute(
    tsx,
    ["scripts/owner.ts", "init", env.KUHUB_E2E_OWNER_EMAIL],
    env.KUHUB_E2E_OWNER_PASSWORD,
  );
  if (!process.argv[2])
    await execute("node_modules/vitest/vitest.mjs", ["run"]);
  stopId = await startId(env);
  server = spawn(process.execPath, ["scripts/start-standalone.mjs"], {
    env,
    stdio: "inherit",
  });
  const start = performance.now();
  let ready = false;
  for (let attempt = 0; attempt < 45 && server.exitCode === null; attempt++) {
    ready = await fetch(origin + "/api/ready", {
      signal: AbortSignal.timeout(1500),
    })
      .then((r) => r.ok)
      .catch(() => false);
    if (ready) break;
    await new Promise((done) => setTimeout(done, 250));
  }
  assert.ok(ready, "Standalone readiness");
  const boot = Math.round(performance.now() - start);
  const read = performance.now();
  const catalog = await fetch(origin + "/api/v1/projects");
  assert.equal((await catalog.json()).data.length, 10);
  const requestMs = Math.round(performance.now() - read);
  await new Promise(resolve=>setTimeout(resolve,2000));
  let rss;
  if (process.platform === "win32") {
    rss = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `(Get-Process -Id ${server.pid}).WorkingSet64`,
      ],
      { encoding: "utf8", windowsHide: true },
    ).stdout?.trim();
  }
  console.log(
    `Ready in ${boot} ms; local catalog ${requestMs} ms${rss ? `; working set ${(Number(rss) / 1024 ** 2).toFixed(1)} MiB` : ""}`,
  );
  await execute("node_modules/@playwright/test/cli.js", [
    "test",
    ...process.argv.slice(2),
  ]);
  if (!process.argv[2]) {
    await (
      await import("./access-bench.mjs")
    ).measure(env, server.pid, boot, rss);
    const keys = async () =>
      (
        await (
          await fetch(
            (
              await (
                await fetch(env.KU_ISSUER + "/.well-known/openid-configuration")
              ).json()
            ).jwks_uri,
          )
        ).json()
      ).keys.map((k) => k.kid);
    const before = await keys();
    const exit = once(server, "exit");
    server.kill();
    await exit;
    stopId();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    stopId = await startId(env);
    assert.deepEqual(await keys(), before);
    server = spawn(process.execPath, ["scripts/start-standalone.mjs"], {
      env,
      stdio: "inherit",
    });
    for (let i = 0; i < 100; i++) {
      if (
        await fetch(origin + "/api/ready")
          .then((r) => r.ok)
          .catch(() => false)
      )
        break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    assert.equal((await fetch(origin + "/api/ready")).status, 200);
    console.log("Web and OIDC restart verified");
  }
  await execute(tsx, ["scripts/identity-cleanup.ts"]);
  await databaseAdmin.query(
    `ALTER DATABASE ${database} WITH ALLOW_CONNECTIONS false`,
  );
  await databaseAdmin.query(
    "select pg_terminate_backend(pid) from pg_stat_activity where datname=$1",
    [database],
  );
  const during = await Promise.all(
    ["/api/health", "/api/ready", "/api/v1/projects"].map((path) =>
      fetch(origin + path),
    ),
  );
  assert.deepEqual(
    during.map((r) => r.status),
    [200, 503, 503],
  );
  await databaseAdmin.query(
    `ALTER DATABASE ${database} WITH ALLOW_CONNECTIONS true`,
  );
  assert.equal((await fetch(origin + "/api/ready")).status, 200);
  console.log(
    "Database outage: liveness 200, readiness/catalog 503, recovery 200.",
  );
} finally {
  stopId?.();
  if (server?.exitCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
  if (created)
    await databaseAdmin.query(`DROP DATABASE ${database} WITH (FORCE)`);
  await databaseAdmin.end();
  if (dirname(storage) === parent && basename(storage).startsWith("qa-media-"))
    await rm(storage, { recursive: true, force: true });
}
