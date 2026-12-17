import { identityEnv, startId } from "./local-id.mjs";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import EmbeddedPostgres from "embedded-postgres";

const base = resolve(".kuhub-preview");
const databaseDir = resolve(base, "pg42");
const environmentFile = resolve(base, "runtime42.env");
const dbPort = 55443;
const webPort = 32200;
mkdirSync(base, { recursive: true });
if (!existsSync(environmentFile)) {
  const password = randomBytes(24).toString("hex");
  writeFileSync(
    environmentFile,
    `DATABASE_URL=postgresql://kuhub:${password}@127.0.0.1:${dbPort}/postgres\nAPP_ORIGIN=http://127.0.0.1:${webPort}\nKUHUB_STORAGE_DIR=.kuhub-preview/media\n`,
    { flag: "wx", mode: 0o600 },
  );
}
process.loadEnvFile(environmentFile);
const config = new URL(process.env.DATABASE_URL);
if (
  config.hostname !== "127.0.0.1" ||
  Number(config.port) !== dbPort ||
  config.username !== "kuhub"
)
  throw new Error("Invalid local preview database configuration.");
const postgres = new EmbeddedPostgres({
  databaseDir,
  port: dbPort,
  user: config.username,
  password: config.password,
  authMethod: "scram-sha-256",
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-h", "127.0.0.1"],
  onLog: () => {},
  onError: (error) => console.error(String(error).split("\n")[0]),
});
let child, stopId;
let started = false;
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  stopId?.();
  child?.kill();
  if (started) await postgres.stop();
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => void stop());
function run(script, ...args) {
  return new Promise((resolveRun, reject) => {
    child = spawn(process.execPath, [script, ...args], {
      stdio: "inherit",
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
    });
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 || stopping
        ? resolveRun()
        : reject(new Error("Preview command failed.")),
    );
  });
}
try {
  if (!existsSync(resolve(databaseDir, "PG_VERSION")))
    await postgres.initialise();
  await postgres.start();
  started = true;
  const runtime = "node_modules/tsx/dist/cli.mjs";
  console.log("Local PostgreSQL listening on 127.0.0.1:" + dbPort);
  await run(runtime, "scripts/migrate.ts");
  await run(runtime, "scripts/import-catalog.ts");
  Object.assign(process.env, identityEnv("http://127.0.0.1:" + webPort), {
    PORT: String(webPort),
  });
  process.env.KUHUB_STORAGE_DIR = resolve(base, "media42");
  stopId = await startId(process.env);
  await run("scripts/start-standalone.mjs");
} finally {
  await stop();
}
