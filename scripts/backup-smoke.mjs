import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import { basename, dirname, resolve } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import sharp from "sharp";

const parent = resolve(".kuhub-preview");
await mkdir(parent, { recursive: true });
const workspace = await mkdtemp(resolve(parent, "backup-smoke-"));
const user = "kuhub";
const password = randomBytes(24).toString("hex");
const ownerPassword = randomBytes(24).toString("hex");
const storageKey = randomUUID();
const source = resolve(workspace, "source");
const restored = resolve(workspace, "restored");
const port = 55442;
const environment = {
  ...process.env,
  DATABASE_URL: `postgresql://${user}:${password}@127.0.0.1:${port}/postgres`,
};
const open = (path) =>
  new EmbeddedPostgres({
    databaseDir: path,
    port,
    user,
    password,
    persistent: true,
    authMethod: "scram-sha-256",
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-h", "127.0.0.1"],
    onLog: () => {},
    onError: (error) => console.error(String(error).split("\n")[0]),
  });
function cli(file, args = [], input, cwd = process.cwd()) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(
      process.execPath,
      [resolve("node_modules/tsx/dist/cli.mjs"), resolve(file), ...args],
      {
        cwd,
        env: environment,
        stdio: [input ? "pipe" : "ignore", "pipe", "inherit"],
      },
    );
    let output = "";
    child.stdout.on("data", (bytes) => {
      output += bytes;
    });
    if (input) child.stdin.end(input);
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 ? resolveRun(output) : reject(new Error("Setup step failed")),
    );
  });
}
let active;
try {
  const database = open(resolve(source, "pg"));
  await mkdir(resolve(source, "media"), { recursive: true });
  await database.initialise();
  await database.start();
  active = database;
  await mkdir(resolve(workspace, "migrations"));
  await cp(
    "migrations/0001-platform.sql",
    resolve(workspace, "migrations/0001-platform.sql"),
  );
  await cli("scripts/migrate.ts", [], undefined, workspace);
  await cli("scripts/import-catalog.ts");
  const repeated = JSON.parse(await cli("scripts/import-catalog.ts"));
  assert.equal(repeated.inserted.projects.length, 0);
  assert.equal(repeated.inserted.announcements.length, 0);
  await cli(
    "scripts/owner.ts",
    ["init", "backup-smoke@kuhub.test"],
    ownerPassword,
  );
  const picture = await sharp({
    create: { width: 3, height: 3, channels: 3, background: "#19415d" },
  })
    .png()
    .toBuffer();
  await writeFile(resolve(source, "media", storageKey), picture, {
    flag: "wx",
  });
  const initial = database.getPgClient("postgres", "127.0.0.1");
  await initial.connect();
  let stored;
  try {
    const media = await initial.query(
      "insert into media (key,mime_type,size,alt,status) values ($1,'image/png',$2,'Backup fixture','published') returning id",
      [storageKey, picture.length],
    );
    await initial.query(
      "update projects set cover_media_id=$1 where id='eventflow'",
      [media.rows[0].id],
    );
    await initial.query(
      "insert into releases (project_id,version,channel,status,published_at) values ('eventflow','9.0.0','internal','published',now())",
    );
    stored = await initial.query(
      "select password_hash from admins where email='backup-smoke@kuhub.test'",
    );
  } finally {
    await initial.end();
  }
  await cli("scripts/migrate.ts");
  await cli("scripts/migrate.ts");
  const check = database.getPgClient("postgres", "127.0.0.1");
  await check.connect();
  await check.query(
    "insert into members(username,display_name,email,password_hash) values('backup','Backup','backup@example.test','disabled')",
  );
  await check.query(`insert into ku_products(id,name) values('backup','Backup');
  insert into access_plans(product,key,version,name,period,device_limit,trial_days,public,available) values('backup','pro',1,'Pro','lifetime',2,0,false,true);
  insert into access_subscriptions(product,member_id,source,plan,status,starts) select 'backup',m.id,'manual',p.id,'active',now() from members m,access_plans p where m.username='backup' and p.product='backup'`);
  await check.end();
  await database.stop();
  active = undefined;
  await cp(source, restored, { recursive: true });
  const copy = open(resolve(restored, "pg"));
  await copy.start();
  active = copy;
  const restoredClient = copy.getPgClient("postgres", "127.0.0.1");
  await restoredClient.connect();
  try {
    assert.equal((await restoredClient.query("select device_limit from access_subscriptions s join access_plans p on p.id=s.plan join members m on s.member_id=m.id where m.username='backup' and s.status='active'")).rows[0].device_limit,2);
    assert.equal(
      (await restoredClient.query("select username from members")).rows[0]
        .username,
      "backup",
    );
    assert.equal(
      (await restoredClient.query("select * from announcements")).rowCount,
      1,
    );
    const count = await restoredClient.query(
      "select count(*)::int total from projects",
    );
    assert.equal(count.rows[0].total, 10);
    assert.deepEqual(
      (
        await restoredClient.query(
          "select password_hash from admins where email='backup-smoke@kuhub.test'",
        )
      ).rows,
      stored.rows,
    );
    assert.equal(
      (
        await restoredClient.query(
          "select version from releases where project_id='eventflow'",
        )
      ).rows[0].version,
      "9.0.0",
    );
    const linked = await restoredClient.query(
      "select media.key as storage_key from media join projects on projects.cover_media_id=media.id where projects.id='eventflow'",
    );
    assert.equal(linked.rows[0].storage_key, storageKey);
    assert.deepEqual(
      await readFile(resolve(restored, "media", storageKey)),
      picture,
    );
    console.log(
      "Cold PostgreSQL snapshot restored into a separate directory. Owner, projects, release, media and repeated import verified.",
    );
  } finally {
    await restoredClient.end();
  }
} finally {
  await active?.stop();
  if (
    dirname(workspace) === parent &&
    basename(workspace).startsWith("backup-smoke-")
  )
    await rm(workspace, { recursive: true, force: true });
}
