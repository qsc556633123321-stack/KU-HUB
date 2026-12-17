import { test, expect, vi } from "vitest";
import { KuClient } from "../sdk/client";
test("KU SDK does not silently grant on malformed responses, outage, or revoked session", async () => {
  const session = {
    login: async () => "ephemeral",
    revoke: vi.fn(async () => {}),
  };
  const client = await KuClient.login(
    "https://issuer.invalid",
    "demo-a",
    "1.0.0",
    session,
  );
  const fake = vi.spyOn(globalThis, "fetch");
  try {
    fake
      .mockResolvedValueOnce(Response.json({ data: [{ allowed: 1 }] }))
      .mockRejectedValueOnce(Error("outage"))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(client.features()).rejects.toMatchObject({ status: 502 });
    await expect(client.features()).rejects.toThrow("outage");
    await expect(client.access()).rejects.toMatchObject({ status: 401 });
    await expect(client.features()).rejects.toMatchObject({ status: 401 });
    expect(fake).toHaveBeenCalledTimes(3);
  } finally {
    fake.mockRestore();
  }
});
