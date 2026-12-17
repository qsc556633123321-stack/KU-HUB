import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import { getPool } from "../platform/db";
function version() {
  const v = process.env.KU_KEY_ID || "v1";
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(v)) throw Error("Invalid key ID");
  return v;
}
function key(id = version()) {
  const value =
    id === version()
      ? process.env.KU_KEY
      : JSON.parse(process.env.KU_PREVIOUS_KEYS || "{}")[id];
  const bytes = Buffer.from(value || "", "base64");
  if (bytes.length !== 32) throw Error("Missing KU key");
  return bytes;
}
export function seal(secret: string, context = "client") {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(context));
  return (
    version() +
    "." +
    Buffer.concat([
      iv,
      c.update(secret, "utf8"),
      c.final(),
      c.getAuthTag(),
    ]).toString("base64")
  );
}
export function open(value: string, context = "client") {
  const [id, payload] = value.includes(".") ? value.split(".") : ["v1", value];
  const b = Buffer.from(payload, "base64"),
    d = createDecipheriv("aes-256-gcm", key(id), b.subarray(0, 12));
  d.setAAD(Buffer.from(context));
  d.setAuthTag(b.subarray(-16));
  return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString();
}
export const digest = (v: string) =>
  createHash("sha256").update(v).digest("hex");
export async function revokeAll(id: string) {
  await getPool().query(
    "WITH gone AS (DELETE FROM ku_grants WHERE member_id=$1 RETURNING id) DELETE FROM ku_objects WHERE subject=(SELECT subject::text FROM members WHERE id=$1) OR grant_key IN (SELECT id FROM gone)",
    [id],
  );
}
export async function revokeClient(id: string) {
  await getPool().query(
    "WITH gone AS (DELETE FROM ku_grants WHERE client_id=$1 RETURNING id) DELETE FROM ku_objects WHERE client_id=$1 OR grant_key IN (SELECT id FROM gone)",
    [id],
  );
}
