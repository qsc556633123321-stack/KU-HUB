import { test, expect, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { open, seal, digest } from "../src/identity/grants";
import { notify, deliver } from "../src/identity/mail";
import { getPool, closeDb } from "../src/platform/db";
test("key rotation accepts legacy ciphertext, rejects untrusted AAD and retired keys", () => {
  const older = randomBytes(32).toString("base64");
  try {
    vi.stubEnv("KU_KEY_ID", "v1");
    vi.stubEnv("KU_KEY", older);
    const original = seal("data", "test");
    vi.stubEnv("KU_KEY_ID", "new");
    vi.stubEnv("KU_KEY", randomBytes(32).toString("base64"));
    vi.stubEnv("KU_PREVIOUS_KEYS", JSON.stringify({ v1: older }));
    expect(open(original.split(".")[1], "test")).toBe("data");
    expect(() => open(original, "wrong")).toThrow();
    vi.stubEnv("KU_PREVIOUS_KEYS", "{}");
    expect(() => open(original, "test")).toThrow();
  } finally {
    vi.unstubAllEnvs();
  }
});
test.skipIf(
  !process.env.QUALITY_DATABASE_URL ||
    process.env.QUALITY_DATABASE_URL !== process.env.DATABASE_URL,
)(
  "mail duplicate, retry exhaustion, stale link and crash recovery",
  async () => {
    const db = getPool();
    const email = randomUUID() + "@example.test";
    const get = async () =>
      (await db.query("select * from ku_mail order by created_at desc limit 1"))
        .rows[0];
    try {
      vi.stubEnv("KU_MAILBOX", "http://127.0.0.1:1");
      vi.stubEnv("KU_ORIGIN", "http://127.0.0.1:12345");
      const send = () => notify(email, "test", "hello");
      await Promise.all([send(), send()]);
      const first = await get();
      expect(first.status).toBe("retry");
      expect(first.payload.includes(email)).toBe(false);
      for (let i = 1; i <= 4; i++) {
        await db.query("update ku_mail set next_at=now() where id=$1", [
          first.id,
        ]);
        await Promise.all([deliver(first.id), deliver(first.id)]);
      }
      expect((await get()).status).toBe("failed");
      expect((await get()).attempts).toBe(5);
      await notify(email, "test", "hello", "http://127.0.0.1/#token=inactive");
      expect((await get()).status).toBe("expired");
      expect((await get()).challenge).toBe(digest("inactive"));
      vi.unstubAllEnvs();
      const mock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(new Response("ok"));
      vi.stubEnv("KU_MAILBOX", "http://127.0.0.1:1");
      vi.stubEnv("KU_ORIGIN", "http://127.0.0.1:12345");
      await db.query(
        "update ku_mail set next_at=now(),status='sending',attempts=0 where id=$1",
        [first.id],
      );
      await deliver(first.id);
      expect(mock).toHaveBeenCalledOnce();
      expect(
        (
          await db.query("select payload,status from ku_mail where id=$1", [
            first.id,
          ])
        ).rows[0],
      ).toEqual({ payload: null, status: "sent" });
    } finally {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      await closeDb();
    }
  },
);
