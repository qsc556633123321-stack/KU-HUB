import { z } from "zod";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import {
  currentAdmin,
  verifyMutation,
  verifyPassword,
  reserveLogin,
} from "@/platform/auth";
import { getDb } from "@/platform/db";
import { verifyFactor } from "@/platform/admin-factor";
import { auditLogs } from "@/platform/schema";
export async function POST(req: Request) {
  const requestId = randomUUID();
  const reply = (status: number, codes?: string[]) =>
    Response.json(
      { requestId, codes, ok: status === 200 },
      {
        status,
        headers: {
          "Cache-Control": "private,no-store",
          "X-Request-ID": requestId,
        },
      },
    );
  try {
    const admin = await currentAdmin();
    if (!admin || !verifyMutation(req, admin.csrf)) return reply(403);
    if (
      !req.headers.get("content-type")?.startsWith("application/json") ||
      Number(req.headers.get("content-length")) > 4096
    )
      return reply(400);
    const data = z
      .object({
        password: z.string().max(128),
        code: z.string().max(64).optional(),
        reason: z.string().trim().min(3).max(120),
        confirm: z.literal("on"),
        id: z.uuid().optional(),
      })
      .safeParse(await req.json().catch(() => null));
    if (!data.success) return reply(400);
    const { password, code, id, reason } = data.data;
    const key = "security:" + admin.id;
    if (!(await reserveLogin(key))) return reply(429);
    return await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(447111)`);
      const [actor] = (
        await tx.execute<{ password_hash: string }>(
          sql`select a.password_hash from admins a join sessions s on s.admin_id=a.id where a.disabled_at is null and a.id=${admin.id} and s.id=${admin.sessionId} and s.expires_at>now() for update`,
        )
      ).rows;
      let ok = !!actor && (await verifyPassword(password, actor.password_hash));
      let codes: string[] | undefined;
      if (ok && id)
        ok = !!(
          await tx.execute(
            sql`delete from sessions where id=${id} and admin_id=${admin.id}`,
          )
        ).rowCount;
      if (ok && !id) {
        const result = await verifyFactor(tx, admin, code, true);
        ok = result.kind === "verified";
        if (result.kind === "verified") codes = result.codes;
      }
      if (ok)
        await tx.execute(sql`delete from login_attempts where key=${key}`);
      await tx
        .insert(auditLogs)
        .values({
          actorId: admin.id,
          targetType: "admin",
          targetId: admin.id,
          action: id ? "session.revoke" : "mfa.regenerate",
          outcome: ok ? "success" : "failure",
          summary: reason,
          requestId,
        });
      return reply(ok ? 200 : 403, codes);
    });
  } catch {
    return reply(503);
  }
}
