import { randomBytes, generateKeyPairSync } from "node:crypto";
import { writeFileSync } from "node:fs";
import { getPool, closeDb } from "../src/platform/db.ts";
import { open, seal } from "../src/identity/grants.ts";
const random = () => randomBytes(32).toString("base64url");
function signing() {
  const jwk = generateKeyPairSync("rsa", {
    modulusLength: 3072,
  }).privateKey.export({ format: "jwk" });
  return { ...jwk, kid: random(), alg: "RS256", use: "sig" };
}
async function encrypt() {
  const db = await getPool().connect();
  try {
    await db.query("begin");
    for (const [table, column, aad] of [
      ["members", "mfa_secret", "id::text"],
      ["members", "setup_secret", "id::text"],
      ["admin_factors", "secret", "'admin:'||admin_id"],
      ["ku_clients", "secret", "'client'"],
      ["ku_objects", "data", "model||key"],
      ["ku_mail", "payload", "'mail:'||id"],
    ]) {
      await db.query("lock table " + table + " in access exclusive mode");
      while (true) {
        const rows = (
          await db.query(
            "select ctid, " +
              column +
              " payload," +
              aad +
              " aad from " +
              table +
              " where " +
              column +
              " is not null and split_part(" +
              column +
              ",'.',1)<>$1 limit 100",
            [process.env.KU_KEY_ID || "v1"],
          )
        ).rows;
        if (!rows.length) break;
        for (const row of rows)
          await db.query(
            "update " + table + " set " + column + "=$1 where ctid=$2",
            [seal(open(row.payload, row.aad), row.aad), row.ctid],
          );
      }
    }
    await db.query("commit");
  } finally {
    db.release(true);
    await closeDb();
  }
}
async function main() {
  const action = process.argv[2];
  if (action === "reencrypt") {
    await encrypt();
    return;
  }
  const current = action === "init" ? [] : JSON.parse(process.env.KU_JWKS).keys;
  if (action === "list") {
    console.table(current.map(({ kid, alg }) => ({ kid, alg })));
    return;
  }
  const deadlines = JSON.parse(process.env.KU_RETIRED_KEYS || "{}");
  let keys = current;
  const env = {};
  if (action === "init") {
    Object.assign(env, {
      KU_MANIFEST_KEY: generateKeyPairSync("ed25519")
        .privateKey.export({ format: "der", type: "pkcs8" })
        .toString("base64"),
      KU_KEY: random(),
      KU_COOKIE_KEYS: random(),
      KU_KEY_ID: "v1",
    });
    keys = [signing()];
  } else if (action === "rotate") {
    deadlines[current[0].kid] = Date.now() + 86400000;
    keys = [signing(), ...current];
  } else if (action === "prune") {
    keys = current.filter(
      (k) => !deadlines[k.kid] || deadlines[k.kid] > Date.now(),
    );
  } else if (action === "revoke") {
    const kid = process.argv[3];
    if (!current.some((k) => k.kid === kid)) throw Error();
    keys = current.filter((k) => k.kid !== kid);
    if (current[0].kid === kid) keys.unshift(signing());
  } else if (action === "encryption") {
    if (!process.env.KU_KEY) throw Error();
    Object.assign(env, {
      KU_KEY: random(),
      KU_KEY_ID: random().slice(0, 16),
      KU_PREVIOUS_KEYS: JSON.stringify({
        ...JSON.parse(process.env.KU_PREVIOUS_KEYS || "{}"),
        [process.env.KU_KEY_ID || "v1"]: process.env.KU_KEY,
      }),
    });
  } else throw Error();
  if (!keys.length) throw Error();
  env.KU_JWKS = JSON.stringify({ keys });
  env.KU_RETIRED_KEYS = JSON.stringify(deadlines);
  const file = ".env.keys-" + Date.now();
  writeFileSync(
    file,
    Object.entries(env)
      .map(([k, v]) => k + "='" + v + "'")
      .join("\n") + "\n",
    { flag: "wx", mode: 0o600 },
  );
  console.log("Created private config " + file);
}
main().catch(() => {
  console.error("Key management failed. Check action and environment.");
  process.exitCode = 1;
});
