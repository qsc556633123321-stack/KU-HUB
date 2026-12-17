import { requiresFactor,verifyFactor } from "./admin-factor";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb } from "./db";
import { admins, auditLogs, loginAttempts, sessions } from "./schema";

const derivePassword = promisify(scrypt);
const keyLength = 64;
const dummyHash = `scrypt:${"0".repeat(32)}:${"0".repeat(128)}`;
export const adminEmail = z.string().trim().toLowerCase().email().max(254);
export const ownerPassword = z.string().min(14).max(128);
export const adminRole = z.enum(["owner", "admin", "editor", "viewer"]);
export type AdminRole = z.infer<typeof adminRole>;
export type AdminPermission = "read" | "edit" | "publish" | "manage-admins";
const permissions: Record<AdminRole, ReadonlySet<AdminPermission>> = {
  owner: new Set(["read", "edit", "publish", "manage-admins"]),
  admin: new Set(["read", "edit", "publish"]),
  editor: new Set(["read", "edit"]),
  viewer: new Set(["read"]),
};

export function can(role: AdminRole, permission: AdminPermission) {
  return permissions[role].has(permission);
}

export async function hashPassword(password: string) {
  const valid = ownerPassword.parse(password);
  const salt = randomBytes(16).toString("hex");
  const key = await derivePassword(valid, salt, keyLength) as Buffer;
  return `scrypt:${salt}:${key.toString("hex")}`;
}

export async function verifyPassword(password: string, encoded: string | undefined) {
  const matches = /^scrypt:([a-f0-9]{32}):([a-f0-9]{128})$/.exec(encoded ?? "");
  const [, salt, digest] = matches ?? dummyHash.split(":");
  const key = await derivePassword(password, salt, keyLength) as Buffer;
  return timingSafeEqual(key, Buffer.from(digest, "hex")) && matches !== null;
}

export function credentialHash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function newSessionToken() {
  return randomBytes(32).toString("hex");
}

export function csrfFor(token: string) {
  return credentialHash(`kuhub-admin-csrf:${token}`);
}

export const sessionCookie = process.env.NODE_ENV === "production" ? "__Host-kuhub_admin" : "kuhub_admin";
export const sessionSeconds = 8 * 3600;
export const sessionOptions = {
  httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/",
  maxAge: sessionSeconds,
} as const;
const tokenPattern = /^[a-f0-9]{64}$/;
const publicAdmin = { id: admins.id, email: admins.email, name: admins.name, role: admins.role };
export type Admin = { id: string; email: string; name: string; role: AdminRole };

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || request.headers.get("sec-fetch-site") === "cross-site") return false;
  const configured = process.env.KUHUB_ADMIN_ORIGIN ?? process.env.ADMIN_ORIGIN ?? process.env.APP_ORIGIN;
  try {
    const expected = new URL(configured || request.url);
    const localPreview = expected.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(expected.hostname);
    if (process.env.NODE_ENV === "production" && (!configured || (expected.protocol !== "https:" && !localPreview))) return false;
    return origin === expected.origin;
  } catch {
    return false;
  }
}

async function cookieToken() {
  const token = (await cookies()).get(sessionCookie)?.value ?? "";
  return tokenPattern.test(token) ? token : "";
}

export async function currentAdmin() {
  const token = await cookieToken();
  if (!token) return null;
  const [admin] = await getDb().select({ ...publicAdmin,sessionId:sessions.id,mfa:sql<boolean>`sessions.mfa_at is not null`,freshMfa:sql<boolean>`coalesce(sessions.mfa_at>now()-interval '15 minutes',false)` }).from(sessions)
    .innerJoin(admins, eq(admins.id, sessions.adminId))
    .where(and(eq(sessions.tokenHash, credentialHash(token)), gt(sessions.expiresAt, new Date()), isNull(admins.disabledAt)));
  return admin && (admin.mfa||!requiresFactor(admin.role)) ? { ...admin, csrf: csrfFor(token) } : null;
}

export function verifyMutation(request: Request, csrf: string) {
  const submitted = request.headers.get("x-csrf-token") ?? "";
  return sameOrigin(request) && tokenPattern.test(submitted) &&
    timingSafeEqual(Buffer.from(submitted, "hex"), Buffer.from(csrf, "hex"));
}

export async function revokeSession() {
  const token = await cookieToken();
  if (token) await getDb().delete(sessions).where(eq(sessions.tokenHash, credentialHash(token)));
}

const windowMs = 15 * 60 * 1000;
export async function reserveLogin(emailKey: string) {
  return getDb().transaction(async (tx) => {
    // Serialize reservation across instances and limit anonymous attempts without trusting proxy headers.
    await tx.execute(sql`select pg_advisory_xact_lock(447110)`);
    const now = new Date();
    const cutoff = new Date(now.getTime() - windowMs);
    await tx.delete(loginAttempts).where(sql`${loginAttempts.updatedAt} < ${cutoff} and ${loginAttempts.lockedUntil} < ${now}`);
    for (const [key, limit] of [[emailKey, 8], ["global", 100]] as const) {
      const [record] = await tx.select().from(loginAttempts).where(eq(loginAttempts.key, key));
      if (record?.lockedUntil && record.lockedUntil > now) return false;
      const reset = !record || record.updatedAt < cutoff;
      const failures = reset ? 1 : record.failures + 1;
      const lockedUntil = failures >= limit ? new Date(now.getTime() + windowMs) : now;
      await tx.insert(loginAttempts).values({ key, failures, lockedUntil, updatedAt: now })
        .onConflictDoUpdate({ target: loginAttempts.key, set: { failures, lockedUntil, updatedAt: now } });
    }
    return true;
  });
}

export async function authenticate(email: string, password: string, code?:string) {
  const db = getDb();
  const emailKey = credentialHash(email);
  if (!await reserveLogin(emailKey)) return { kind: "limited" } as const;
  const [candidate] = await db.select({ ...publicAdmin, passwordHash: admins.passwordHash }).from(admins)
    .where(and(eq(admins.email, email), isNull(admins.disabledAt)));
  if (!await verifyPassword(password, candidate?.passwordHash) || !candidate) {
    return { kind: "invalid" } as const;
  }

  const token = newSessionToken();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(447111)`);
    const [active] = await tx.select(publicAdmin).from(admins).where(and(
      eq(admins.id, candidate.id), eq(admins.passwordHash, candidate.passwordHash), isNull(admins.disabledAt),
    ));
    if (!active) return { kind: "invalid" } as const;
    const factor=await verifyFactor(tx,active,code);
    if(factor.kind!=="verified"&&factor.kind!=="skip")return factor;
    await tx.insert(sessions).values({
      adminId: active.id, tokenHash: credentialHash(token),
      expiresAt: new Date(Date.now() + sessionSeconds * 1000),
    });
    if(factor.kind==="verified")await tx.execute(sql`update sessions set mfa_at=now() where token_hash=${credentialHash(token)}`);
    await tx.delete(loginAttempts).where(eq(loginAttempts.key, emailKey));
    await tx.delete(sessions).where(sql`${sessions.expiresAt} <= now()`);
    return { kind: "authenticated", admin: active, token,codes:factor.kind==="verified"?factor.codes:undefined } as const;
  });
}

export async function listAdmins() {
  return getDb().select({ ...publicAdmin, disabledAt: admins.disabledAt }).from(admins).orderBy(admins.email);
}

export async function listAudit() {
  return getDb().select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(40);
}

export async function writeAdminAudit(input: {
  actorId?: string; action: string; targetType: string; targetId: string; summary: string;
  outcome: "success" | "failure"; requestId: string;
}) {
  await getDb().insert(auditLogs).values(input);
}

export const adminInput = z.object({
  email: adminEmail.optional(), name: z.string().trim().min(1).max(100),
  role: adminRole, password: ownerPassword.optional(), enabled: z.boolean().default(true),
}).strict();

export async function mutateAdmin(actorId: string, requestId: string, id: string | undefined, input: z.infer<typeof adminInput>) {
  const passwordHash = input.password ? await hashPassword(input.password) : undefined;
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(447111)`);
    const [actor] = await tx.select(publicAdmin).from(admins).where(and(eq(admins.id, actorId), isNull(admins.disabledAt)));
    if (actor?.role !== "owner") return { status: 403 } as const;
    const [target] = id ? await tx.select().from(admins).where(eq(admins.id, id)) : [];
    if (id && !target) return { status: 404 } as const;
    if (!target && (!passwordHash || !input.email)) return { status: 400 } as const;
    if (target?.role === "owner" && !target.disabledAt && (!input.enabled || input.role !== "owner")) {
      const owners = await tx.select({ id: admins.id }).from(admins).where(and(eq(admins.role, "owner"), isNull(admins.disabledAt)));
      if (owners.length <= 1) return { status: 409 } as const;
    }
    const now = new Date();
    const fields = { name: input.name, role: input.role, disabledAt: input.enabled ? null : now, updatedAt: now };
    const [updated] = target
      ? await tx.update(admins).set({ ...fields, ...(passwordHash ? { passwordHash } : {}) })
        .where(eq(admins.id, target.id)).returning(publicAdmin)
      : await tx.insert(admins).values({ ...fields, email: input.email!, passwordHash: passwordHash! }).returning(publicAdmin);
    if (target && (target.role !== input.role || passwordHash || !input.enabled)) {
      await tx.delete(sessions).where(eq(sessions.adminId, target.id));
    }
    await tx.insert(auditLogs).values({
      actorId, action: target ? "update" : "create", targetType: "admin", targetId: updated.id,
      summary: target ? "更新管理員帳號" : "建立管理員帳號", outcome: "success", requestId,
    });
    return { status: 200, admin: updated } as const;
  });
}
