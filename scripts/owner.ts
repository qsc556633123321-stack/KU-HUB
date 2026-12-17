import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { adminEmail, credentialHash, hashPassword } from "../src/platform/auth";
import { getDb } from "../src/platform/db";
import { admins, auditLogs, loginAttempts, sessions } from "../src/platform/schema";

async function readPassword() {
  if (!process.stdin.isTTY) {
    let password = "";
    for await (const chunk of process.stdin) {
      password += String(chunk);
      if (password.length > 130) throw new Error("Invalid password input");
    }
    return password.replace(/\r?\n$/, "");
  }

  process.stderr.write("Owner password (hidden): ");
  process.stdin.setRawMode(true);
  process.stdin.setEncoding("utf8");
  process.stdin.resume();
  try {
    let password = "";
    for await (const chunk of process.stdin) {
      for (const char of String(chunk)) {
        if (char === "\u0003") throw new Error("Canceled");
        if (char === "\r" || char === "\n") return password;
        if (char === "\u007f" || char === "\b") password = password.slice(0, -1);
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
  const [action, emailInput, extra] = process.argv.slice(2);
  if ((action !== "init" && action !== "reset") || extra || !emailInput) {
    throw new Error("Usage: npm run owner -- <init|reset> <email>");
  }
  const email = adminEmail.parse(emailInput);
  const passwordHash = await hashPassword(await readPassword());
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(447111)`);
    if (action === "init") {
      const existing = await tx.select({ id: admins.id }).from(admins).limit(1);
      if (existing.length) throw new Error("Owner initialization is only available on an empty administrator database");
      const [created] = await tx.insert(admins).values({ email, name: "Owner", role: "owner", passwordHash }).returning({ id: admins.id });
      await tx.insert(auditLogs).values({ actorId: created.id, action: "initialize", targetType: "admin", targetId: created.id,
        summary: "從受控命令初始化 Owner", outcome: "success", requestId: randomUUID() });
      return;
    }
    const [account] = await tx.select().from(admins).where(eq(admins.email, email));
    if (!account || account.role !== "owner" || account.disabledAt) throw new Error("Active Owner not found");
    await tx.update(admins).set({ passwordHash, updatedAt: new Date() }).where(eq(admins.id, account.id));
    await tx.delete(sessions).where(eq(sessions.adminId, account.id));
    await tx.delete(loginAttempts).where(eq(loginAttempts.key, credentialHash(email)));
    await tx.insert(auditLogs).values({ actorId: account.id, action: "reset-password", targetType: "admin", targetId: account.id,
      summary: "從受控命令重設 Owner 密碼", outcome: "success", requestId: randomUUID() });
  });
  console.log(action === "init" ? "Owner initialized." : "Owner password reset. Existing sessions revoked.");
}

main().then(() => process.exit(0), () => {
  console.error("Owner operation failed. Check the command, protected database connection, account and password policy.");
  process.exit(1);
});
