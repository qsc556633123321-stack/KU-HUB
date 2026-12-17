import { randomUUID } from "node:crypto";
import {
  adminEmail,
  credentialHash,
  verifyPassword,
  reserveLogin,
} from "../src/platform/auth";
import { getPool, closeDb } from "../src/platform/db";
async function readPassword() {
  if (!process.stdin.isTTY) {
    let password = "";
    for await (const chunk of process.stdin) {
      password += String(chunk);
      if (password.length > 130) throw new Error("Invalid password input");
    }
    return password.replace(/\r?\n$/, "");
  }

  process.stderr.write("Administrator password (hidden): ");
  process.stdin.setRawMode(true);
  process.stdin.setEncoding("utf8");
  process.stdin.resume();
  try {
    let password = "";
    for await (const chunk of process.stdin) {
      for (const char of String(chunk)) {
        if (char === "\u0003") throw new Error("Canceled");
        if (char === "\r" || char === "\n") return password;
        if (char === "\u007f" || char === "\b")
          password = password.slice(0, -1);
        else if (char >= " " && password.length < 129) password += char;
      }
    }
    throw new Error("Missing password input");
  } finally {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stderr.write("\n");
  }
}

async function main() {
  const [action, emailInput, reason] = process.argv.slice(2);
  if (
    action !== "reset" ||
    !reason ||
    reason.trim().length < 4 ||
    reason.length > 180
  )
    throw Error();
  const email = adminEmail.parse(emailInput);
  const password = await readPassword();
  if (!(await reserveLogin("mfa-cli:" + credentialHash(email)))) throw Error();
  const c = await getPool().connect();
  try {
    await c.query("begin");
    await c.query("select pg_advisory_xact_lock(447111)");
    const {
      rows: [admin],
    } = await c.query(
      "select id,password_hash from admins where email=$1 and disabled_at is null for update",
      [email],
    );
    if (!admin || !(await verifyPassword(password, admin.password_hash)))
      throw Error();
    await c.query("delete from admin_factors where admin_id=$1", [admin.id]);
    await c.query("delete from sessions where admin_id=$1", [admin.id]);
    await c.query("delete from login_attempts where key=$1", [
      credentialHash(email),
    ]);
    await c.query(
      "insert into audit_logs(actor_id,target_id,action,target_type,outcome,summary,request_id) values($1::uuid,$1::uuid::text,'mfa.reset','admin','success',$2,$3)",
      [admin.id, reason, randomUUID()],
    );
    await c.query("commit");
    console.log("Administrator sessions revoked. Re-enroll MFA at next login.");
  } catch {
    await c.query("rollback");
    throw Error();
  } finally {
    c.release();
  }
}
main()
  .catch(() => {
    console.error(
      "MFA recovery failed. Check administrator password and command: reset EMAIL REASON",
    );
    process.exitCode = 1;
  })
  .finally(closeDb);
