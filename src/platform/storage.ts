import { randomUUID, createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DeleteObjectCommand, GetObjectCommand, paginateListObjectsV2, S3Client } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import sharp from "sharp";

const formats = {
  ".png": ["image/png", "89504e470d0a1a0a", "media"],
  ".jpg": ["image/jpeg", "ffd8ff", "media"],
  ".jpeg": ["image/jpeg", "ffd8ff", "media"],
  ".webp": ["image/webp", "52494646", "media"],
  ".zip": ["application/zip", "504b0304", "artifact"],
  ".exe": ["application/vnd.microsoft.portable-executable", "4d5a", "artifact"],
  ".msi": ["application/x-msi", "d0cf11e0a1b11ae1", "artifact"],
  ".apk": ["application/vnd.android.package-archive", "504b0304", "artifact"],
} as const;

type Kind = "media" | "artifact";
type Extension = keyof typeof formats;

export class StorageValidationError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const validKey = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function storagePath(key: string) {
  if (!validKey.test(key)) {
    throw new StorageValidationError("檔案識別碼無效。");
  }
  return resolve(/* turbopackIgnore: true */ process.env.KUHUB_STORAGE_DIR || ".kuhub-storage", key);
}

let client: S3Client | undefined;
function s3() {
  const provider = process.env.KUHUB_STORAGE_PROVIDER || "local";
  if (provider === "local") return null;
  if (provider !== "s3") throw new Error("Unsupported storage provider");
  const bucket = process.env.KUHUB_S3_BUCKET;
  if (!bucket) throw new Error("S3 bucket is required");
  client ??= new S3Client({
    region: process.env.KUHUB_S3_REGION || "auto",
    endpoint: process.env.KUHUB_S3_ENDPOINT || undefined,
    forcePathStyle: process.env.KUHUB_S3_FORCE_PATH_STYLE !== "false",
  });
  return { client, bucket };
}

function sizeLimit(kind: Kind) {
  const limit = Number(process.env[kind === "media" ? "KUHUB_MEDIA_MAX_BYTES" : "KUHUB_ARTIFACT_MAX_BYTES"]);
  if (Number.isSafeInteger(limit) && limit > 0) return limit;
  return kind === "media" ? 8 * 1024 ** 2 : 512 * 1024 ** 2;
}

function hasSignature(header: Buffer, extension: Extension) {
  const signature = Buffer.from(formats[extension][1], "hex");
  if (!header.subarray(0, signature.length).equals(signature)) return false;
  if (extension === ".webp") return header.subarray(8, 12).toString() === "WEBP";
  if (extension === ".exe") {
    if (header.length < 64) return false;
    const offset = header.readUInt32LE(60);
    return offset >= 64 && header.subarray(offset, offset + 4).equals(Buffer.from("50450000", "hex"));
  }
  return true;
}

export interface StoredFile {
  storageKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

export async function storeFile(body: ReadableStream<Uint8Array>, originalName: string, kind: Kind): Promise<StoredFile> {
  const extension = extname(originalName).toLowerCase() as Extension;
  if (!Object.hasOwn(formats, extension) || formats[extension][2] !== kind ||
      !originalName || Buffer.byteLength(originalName) > 240 || /[\\/\u0000-\u001f\u007f\p{Surrogate}]/u.test(originalName)) {
    throw new StorageValidationError("檔名或副檔名無效。");
  }
  const key = randomUUID();
  const mimeType = formats[extension][0];
  const object = s3();
  const max = sizeLimit(kind);
  const hash = createHash("sha256");
  let sizeBytes = 0;
  let header = Buffer.alloc(0);
  const headerLength = extension === ".exe" ? 65536 : 12;
  let source = Readable.fromWeb(body as import("node:stream/web").ReadableStream<Uint8Array>);
  if (kind === "media") {
    const pieces: Buffer[] = [];
    let received = 0;
    for await (const chunk of source) {
      const piece = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      received += piece.length;
      if (received > Math.min(max, 16 * 1024 ** 2)) throw new StorageValidationError("圖片超過容量上限。",413);
      pieces.push(piece);
    }
    const image = Buffer.concat(pieces);
    try {
      const info = await sharp(image,{limitInputPixels:16000000}).metadata();
      const format = extension === ".jpg" ? "jpeg" : extension.slice(1);
      if (info.format !== format || !info.width || !info.height || info.width > 4096 || info.height > 4096 || (info.pages ?? 1) > 1) throw new Error("image");
    } catch {
      throw new StorageValidationError("圖片格式、尺寸或影格數不符合限制。");
    }
    source = Readable.from([image]);
  }
  const transform = new Transform({
    transform(chunk: Buffer, _, callback) {
      sizeBytes += chunk.length;
      if (sizeBytes > max) {
        callback(new StorageValidationError("檔案超過容量上限。", 413));
        return;
      }
      hash.update(chunk);
      if (header.length < headerLength) header = Buffer.concat([header, chunk.subarray(0, headerLength - header.length)]);
      callback(null, chunk);
    },
    flush(callback) {
      callback(hasSignature(header, extension) ? undefined : new StorageValidationError("檔案格式與副檔名不符。"));
    },
  });
  if (object) {
    const upload = new Upload({
      client: object.client,
      params: { Bucket: object.bucket, Key: key, Body: transform, ContentType: mimeType },
      queueSize: 1,
    });
    try {
      await Promise.all([upload.done(), pipeline(source, transform)]);
    } catch (error) {
      source.destroy();
      transform.destroy();
      await upload.abort().catch(() => undefined);
      throw error;
    }
  } else {
    const root = resolve(/* turbopackIgnore: true */ process.env.KUHUB_STORAGE_DIR || ".kuhub-storage");
    await mkdir(root, { recursive: true, mode: 0o700 });
    const path = storagePath(key);
    const staging = path + ".partial";
    try {
      await pipeline(source, transform, createWriteStream(staging, { flags: "wx", mode: 0o600 }));
      await rename(staging, path);
    } catch (error) {
      await rm(staging, { force: true });
      throw error;
    }
  }
  return { storageKey: key, originalName, mimeType, sizeBytes, sha256: hash.digest("hex") };
}

export async function openStoredFile(key: string): Promise<ReadableStream<Uint8Array>> {
  const path = storagePath(key);
  const object = s3();
  if (object) {
    const result = await object.client.send(new GetObjectCommand({ Bucket: object.bucket, Key: key }));
    if (!result.Body) throw new Error("Stored file is unavailable");
    return result.Body.transformToWebStream();
  }
  await stat(/* turbopackIgnore: true */ path);
  return Readable.toWeb(createReadStream(/* turbopackIgnore: true */ path)) as ReadableStream<Uint8Array>;
}

export async function removeStoredFile(key: string) {
  const path = storagePath(key);
  const object = s3();
  if (object) await object.client.send(new DeleteObjectCommand({ Bucket: object.bucket, Key: key }));
  else await rm(path, { force: true });
}

export async function* listStorageKeys(before: Date) {
  const object = s3();
  if (object) {
    for await (const page of paginateListObjectsV2({ client: object.client }, { Bucket: object.bucket })) {
      for (const entry of page.Contents ?? []) {
        if (entry.Key && validKey.test(entry.Key) && entry.LastModified && entry.LastModified < before) yield entry.Key;
      }
    }
    return;
  }
  const root = resolve(/* turbopackIgnore: true */ process.env.KUHUB_STORAGE_DIR || ".kuhub-storage");
  await mkdir(root, { recursive: true, mode: 0o700 });
  for (const entry of await readdir(/* turbopackIgnore: true */ root, { withFileTypes: true })) {
    if (!entry.isFile() || !validKey.test(entry.name)) continue;
    const info = await stat(/* turbopackIgnore: true */ storagePath(entry.name)).catch(() => null);
    if (info && info.mtime < before) yield entry.name;
  }
}
