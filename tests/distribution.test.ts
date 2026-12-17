import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compareVersions } from "@/platform/distribution";
import { openStoredFile, removeStoredFile, storeFile } from "@/platform/storage";

const bytes = (value: Uint8Array) => new ReadableStream<Uint8Array>({
  start(controller) {
    controller.enqueue(value.subarray(0, 2));
    controller.enqueue(value.subarray(2));
    controller.close();
  },
});

describe("local distribution storage", () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "kuhub-storage-test-"));
    vi.stubEnv("KUHUB_STORAGE_DIR", directory);
    vi.stubEnv("KUHUB_STORAGE_PROVIDER", "local");
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(directory, { force: true, recursive: true });
  });

  it("writes and reads a stream with a computed digest and independent identifiers", async () => {
    const file = Buffer.alloc(96);
    file.write("MZ");
    file.writeUInt32LE(64, 60);
    file.write("PE", 64);
    const first = await storeFile(bytes(file), "獨立安裝.exe", "artifact");
    const second = await storeFile(bytes(file), "獨立安裝.exe", "artifact");
    expect(first.sha256).toBe(createHash("sha256").update(file).digest("hex"));
    expect(first.sizeBytes).toBe(file.length);
    expect(first.storageKey).not.toBe(second.storageKey);
    expect(Buffer.from(await new Response(await openStoredFile(first.storageKey)).arrayBuffer())).toEqual(file);
    await removeStoredFile(first.storageKey);
    expect(await readdir(directory)).toEqual([second.storageKey]);
  });

  it("rejects traversal, invalid signatures, and over-limit streams without retaining partials", async () => {
    const sample = Buffer.from("a sample payload");
    await expect(storeFile(bytes(sample), "../app.exe", "artifact")).rejects.toMatchObject({ status: 400 });
    await expect(openStoredFile("../app.exe")).rejects.toMatchObject({ status: 400 });
    await expect(storeFile(bytes(sample), "app.exe", "artifact")).rejects.toMatchObject({ status: 400 });
    vi.stubEnv("KUHUB_ARTIFACT_MAX_BYTES", "3");
    await expect(storeFile(bytes(sample), "app.exe", "artifact")).rejects.toMatchObject({ status: 413 });
    expect(await readdir(directory)).toEqual([]);
  });
});

it("orders prerelease and patch versions by SemVer", () => {
  expect(compareVersions("1.1.10", "1.1.9")).toBeGreaterThan(0);
  expect(compareVersions("1.1.10-beta.20", "1.1.10-beta.2")).toBeGreaterThan(0);
  expect(compareVersions("1.1.10-beta.20", "1.1.10")).toBeLessThan(0);
  expect(compareVersions("unknown", "1.1.10")).toBeNull();
});
