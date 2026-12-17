import { randomBytes } from "node:crypto";
import { Secret, TOTP } from "otpauth";
import QR from "qrcode";
import { sql } from "drizzle-orm";
import type { getDb } from "./db";
import { seal, open, digest } from "../identity/grants";
type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
export function requiresFactor(role: string) {
  return (
    role === "owner" ||
    role === "admin" ||
    process.env.KU_ADMIN_MFA_ROLES?.split(",")
      .map((r) => r.trim())
      .includes(role) === true
  );
}
function codes() {
  const values = Array.from({ length: 12 }, () =>
    randomBytes(16).toString("hex"),
  );
  return { values, hashes: values.map(digest) };
}
export async function verifyFactor(
  tx: Tx,
  account: { id: string; email: string; role: string },
  code = "",
  regenerate = false,
) {
  const { id, email, role } = account;
  const [factor] = (
    await tx.execute<{
      secret: string;
      verified_at: Date | null;
      expired: boolean;
    }>(
      sql`select secret,verified_at,created_at<=now()-interval '10 minutes' expired from admin_factors where admin_id=${id} for update`,
    )
  ).rows;
  if (!requiresFactor(role) && !factor?.verified_at && !regenerate)
    return { kind: "skip" } as const;
  const aad = "admin:" + id;
  if (!factor || (!factor.verified_at && factor.expired)) {
    if (regenerate || code) return { kind: "invalid" } as const;
    const secret = new Secret({ size: 20 });
    await tx.execute(
      sql`insert into admin_factors(admin_id,secret) values(${id},${seal(secret.base32, aad)}) on conflict(admin_id) do update set secret=excluded.secret,created_at=now() where admin_factors.verified_at is null`,
    );
    return {
      kind: "setup",
      qr: await QR.toDataURL(
        new TOTP({ issuer: "KUHUB Admin", label: email, secret }).toString(),
      ),
    } as const;
  }
  if (!code) {
    if (factor.verified_at) return { kind: "challenge" } as const;
    return {
      kind: "setup",
      qr: await QR.toDataURL(
        new TOTP({
          issuer: "KUHUB Admin",
          label: email,
          secret: open(factor.secret, aad),
        }).toString(),
      ),
    } as const;
  }
  const timestamp = Date.now(),
    delta = /^\d{6}$/.test(code)
      ? new TOTP({ secret: open(factor.secret, aad) }).validate({
          token: code,
          window: 1,
          timestamp,
        })
      : null;
  const counter = delta === null ? -1 : Math.floor(timestamp / 30000) + delta;
  const consumed = await tx.execute(
    sql`update admin_factors set last_counter=greatest(last_counter,${counter}::bigint),recovery=array_remove(recovery,${digest(code)}),verified_at=coalesce(verified_at,now()) where admin_id=${id} and (${counter}::bigint>last_counter or ${digest(code)}=any(recovery))`,
  );
  if (!consumed.rowCount) return { kind: "invalid" } as const;
  if (regenerate || !factor.verified_at) {
    const { values, hashes } = codes();
    await tx.execute(
      sql`update admin_factors set recovery=ARRAY[${sql.join(
        hashes.map((v) => sql`${v}`),
        sql`,`,
      )}]::text[] where admin_id=${id}`,
    );
    return { kind: "verified", codes: values } as const;
  }
  return { kind: "verified" } as const;
}
