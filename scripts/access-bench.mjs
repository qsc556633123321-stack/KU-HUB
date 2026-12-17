import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import pg from "pg";
export async function measure(env, pid, boot, rss) {
  const origin = env.KU_ORIGIN;
  assert.equal(origin, "http://127.0.0.1:32142");
  assert.match(new URL(env.DATABASE_URL).pathname, /^\/kuhub_qa_/);
  const username = "perf" + randomBytes(4).toString("hex"),
    email = username + "@example.test",
    password = randomBytes(20).toString("hex");
  async function post(action, data) {
    const r = await fetch(origin + "/api/member?action=" + action, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    await r.text();
    assert.ok(r.ok, action + " " + r.status);
    return r.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
  }
  await post("register", {
    username,
    email,
    password,
    confirm: password,
    privacy: true,
    terms: true,
    displayName: "Benchmark",
  });
  const mail = (await (await fetch(env.KU_MAILBOX + "/messages")).json()).find(
    (m) => m.email === email,
  );
  await post("verify", { token: mail.url.split("#token=")[1] });
  const loginMs = [];
  let cookie;
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    cookie = await post("login", { identifier: username, password });
    loginMs.push(Math.round(performance.now() - t));
  }
  const cpu = () =>
    process.platform === "win32"
      ? Number(
          spawnSync(
            "powershell.exe",
            [
              "-NoProfile",
              "-Command",
              "(Get-Process -Id " +
                pid +
                ").TotalProcessorTime.TotalMilliseconds",
            ],
            { encoding: "utf8", windowsHide: true },
          ).stdout.trim(),
        )
      : null;
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try {
    const samples = [];
    for (const concurrency of [1, 4, 8]) {
      const times = [],
        start = cpu(),
        t = performance.now();
      await Promise.all(
        Array.from({ length: concurrency }, async () => {
          for (let i = 0; i < 80 / concurrency; i++) {
            const begin = performance.now();
            const r = await fetch(origin + "/api/v1/products/demo-b/features", {
              headers: { cookie },
            });
            assert.equal(r.status, 200);
            assert.ok((await r.json()).data.some((f) => f.key === "basic"));
            times.push(performance.now() - begin);
          }
        }),
      );
      const elapsedMs = Math.round(performance.now() - t);
      times.sort((a, b) => a - b);
      const pct = (p) =>
        Number(times[Math.ceil(p * times.length) - 1].toFixed(2));
      samples.push({
        concurrency,
        count: times.length,
        elapsedMs,
        webCpuMs: start === null ? null : cpu() - start,
        p50: pct(0.5),
        p95: pct(0.95),
        p99: pct(0.99),
      });
    }
    const postgres = (
      await db.query(
        "select pg_database_size(datname) bytes,numbackends,xact_commit,blks_read,blks_hit from pg_stat_database where datname=current_database()",
      )
    ).rows[0];
    await writeFile(
      "docs/blueprint/v4.2.1/engineering-metrics.json",
      JSON.stringify(
        {
          bootMs: boot,
          postCatalogWorkingSetBytes: Number(rss),
          loginMs,
          samples,
          postgres,
        },
        null,
        2,
      ) + "\n",
    );
  } finally {
    await db.end();
  }
}
