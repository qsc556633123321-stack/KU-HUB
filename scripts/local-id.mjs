import { generateKeyPairSync, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
const random = () => randomBytes(32).toString("base64url");
export function identityEnv(site, qa = false) {
  const file = ".kuhub-preview/id.json";
  const base = qa ? 32300 : 32200;
  const host = "http://127.0.0.1:";
  if (!qa && existsSync(file)) return JSON.parse(readFileSync(file));
  const jwk = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  }).privateKey.export({ format: "jwk" });
  const env = {
    KU_ORIGIN: site,
    KU_PORT: String(base + 1),
    KU_ISSUER: host + (base + 1),
    KU_KEY: random(),
    KU_COOKIE_KEYS: random(),
    KU_JWKS: JSON.stringify({
      keys: [{ ...jwk, use: "sig", alg: "RS256", kid: random() }],
    }),
    KU_MAILBOX: host + (base + 4),
    KU_MAIL_KEY: random(),
    KU_A: random(),
    KU_B: random(),
  };
  if (!qa)
    writeFileSync(file, JSON.stringify(env), { flag: "wx", mode: 0o600 });
  return env;
}
export async function startId(env) {
  const file = ".kuhub-preview/manifest.key";
  if (!env.QUALITY_DATABASE_URL && !existsSync(file))
    writeFileSync(
      file,
      generateKeyPairSync("ed25519").privateKey.export({
        type: "pkcs8",
        format: "der",
      }),
      { flag: "wx", mode: 0o600 },
    );
  env.KU_MANIFEST_KEY ??= (
    env.QUALITY_DATABASE_URL
      ? generateKeyPairSync("ed25519").privateKey.export({
          type: "pkcs8",
          format: "der",
        })
      : readFileSync(file)
  ).toString("base64");
  env.KU_RECOVERY_ENDPOINTS = JSON.stringify({
    "demo-a": "http://127.0.0.1:" + (Number(env.KU_PORT) + 1) + "/fallback",
    "demo-b": "http://127.0.0.1:" + (Number(env.KU_PORT) + 2) + "/fallback",
  });
  const children = ["scripts/issuer.mjs", "scripts/demos.mjs"].map((script) =>
    spawn(process.execPath, ["--import", "tsx", script], {
      env,
      stdio: "inherit",
    }),
  );
  const stop = () => children.forEach((c) => c.kill());
  for (let n = 0; n < 100 && children.every((c) => c.exitCode === null); n++) {
    if (
      await Promise.all(
        [env.KU_ISSUER + "/ready", env.KU_MAILBOX + "/messages"].map((url) =>
          fetch(url)
            .then((r) => r.ok)
            .catch(() => false),
        ),
      ).then((a) => a.every(Boolean))
    )
      return stop;
    await new Promise((done) => setTimeout(done, 200));
  }
  stop();
  throw Error("Local identity startup failed");
}
