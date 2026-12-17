import { expect, type APIRequestContext } from "@playwright/test";
import { Client } from "pg";
import { open } from "../src/identity/grants";
import { TOTP } from "otpauth";
const spare = new Map<string, string[]>();
export async function adminCode(email: string) {
  const code = spare.get(email)?.pop();
  if (code) return code;
  const connectionString = process.env.QUALITY_DATABASE_URL;
  if (
    !connectionString ||
    !/^\/kuhub_qa_[a-f0-9]+$/.test(new URL(connectionString).pathname) ||
    new URL(connectionString).hostname !== "127.0.0.1"
  )
    throw Error("Expected QA database");
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const {
      rows: [f],
    } = await client.query(
      "select admin_id,secret,last_counter from admin_factors f join admins a on a.id=f.admin_id where a.email=$1",
      [email],
    );
    const timestamp = Math.max(
      Date.now(),
      (Number(f.last_counter) + 1) * 30000,
    );
    if (timestamp - Date.now() > 30000)
      await new Promise((done) =>
        setTimeout(done, timestamp - Date.now() - 28800),
      );
    return new TOTP({ secret: open(f.secret, "admin:" + f.admin_id) }).generate(
      { timestamp },
    );
  } finally {
    await client.end();
  }
}
export async function loginAdmin(
  request: APIRequestContext,
  origin: string,
  email: string,
  password: string,
) {
  const post = (code?: string) =>
    request.post("/api/admin/login", {
      headers: { Origin: origin },
      data: { email, password, code },
    });
  const challenge = await post();
  if (challenge.status() !== 202) return challenge;
  expect(challenge.headers()["set-cookie"]).toBeUndefined();
  const r = await post(await adminCode(email));
  const { data } = await r.json();
  if (data?.codes) spare.set(email, data.codes);
  return r;
}
