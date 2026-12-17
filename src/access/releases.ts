import {
  createPrivateKey,
  createPublicKey,
  sign,
  createHash,
} from "node:crypto";
import { getPool } from "@/platform/db";
import { features, qualified } from "./engine";
import { context, identify, type Identity } from "./http";
import { z } from "zod";
import { rcompare } from "semver";
export function manifest(payload: object) {
  if (!process.env.KU_MANIFEST_KEY) return null;
  const key = createPrivateKey({
    key: Buffer.from(process.env.KU_MANIFEST_KEY, "base64"),
    type: "pkcs8",
    format: "der",
  });
  if (key.asymmetricKeyType !== "ed25519") throw Error("Invalid signing key");
  const pub = createPublicKey(key).export({ format: "der", type: "spki" });
  const bytes = Buffer.from(
    JSON.stringify({ ...payload, validUntil: Date.now() + 300000 }),
  );
  return {
    alg: "Ed25519",
    kid: createHash("sha256").update(pub).digest("hex"),
    payload: bytes.toString("base64url"),
    signature: sign(null, bytes, key).toString("base64url"),
  };
}
export async function privateFiles(
  req: Request,
  u: Identity,
  artifact?: string,
  product?: string,
) {
  if (
    (artifact && !z.uuid().safeParse(artifact).success) ||
    (product && u.product && u.product !== product)
  )
    return [];
  const files = await getPool().query(
    `select a.id,a.platform,a.architecture,a.file_name as "fileName",a.size,a.sha256,a.publisher_sha256 as "publisherSha256",r.channel,r.version,r.release_notes as "releaseNotes",r.minimum_supported_version as "minimumSupportedVersion",r.force_update as "forceUpdate",s.product,s.program,s.feature
 from access_releases s join releases r on r.id=s.release_id and s.product=r.project_id join artifacts a on a.release_id=r.id join ku_products p on p.id=s.product join projects j on j.id=r.project_id
 where p.enabled and j.deleted_at is null and j.status='published' and r.status='published' and r.deleted_at is null and r.published_at<=now() and a.storage_key is not null and ($1::uuid is null or a.id=$1) and ($2::text is null or s.product=$2) and (s.program is null or exists(select 1 from access_programs b where b.id=s.program and b.channel=r.channel::text)) order by r.published_at desc`,
    [artifact || null, u.product || product || null],
  );
  const result = [];
  const granted = new Map<string, Set<string>>();
  for (const { feature, program, ...f } of files.rows) {
    if (program && !(await qualified(u.id, f.product, program, f.platform)))
      continue;
    if (feature) {
      if (!granted.has(f.product)) {
        const list = await features(
          u.id,
          f.product,
          await context(req, u, f.product),
        );
        granted.set(
          f.product,
          new Set(list.filter((e) => e.allowed).map((e) => e.key)),
        );
      }
      if (!granted.get(f.product)?.has(feature)) continue;
    }
    result.push({ ...f, downloadUrl: "/api/v1/downloads/" + f.id });
  }
  return result;
}
export async function personalLatest(
  req: Request,
  product: string,
  params: URLSearchParams,
) {
  const u = await identify(req);
  if (!u) return null;
  const channel = params.get("channel") || "stable";
  const entries = (await privateFiles(req, u, undefined, product))
    .filter(
      (f) =>
        f.channel === channel &&
        ["architecture", "platform"].every(
          (k) => !params.has(k) || params.get(k) === f[k],
        ),
    )
    .sort((a, b) => rcompare(a.version, b.version));
  return entries[0] || null;
}
