import { afterEach, describe, expect, it, vi } from "vitest";
import { StatusService } from "@/core/status";

afterEach(() => vi.restoreAllMocks());

const catalogUrl = "https://kuhub.net/";
const eventFlowHealthUrl = "https://eventflow.kuhub.net/api/health";
const now = new Date("2026-11-25T12:00:00Z").getTime();

describe("public service checks", () => {
  it("probes only registry endpoints and verifies the results using fixed methods", async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) =>
      input === eventFlowHealthUrl ? Response.json({ ok: true, internal: "synthetic" }) : new Response(null, { status: 204 }));
    const service = new StatusService(fetcher, () => now);

    expect(await service.getStatus("https://unregistered.invalid/")).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
    expect(await service.getStatuses()).toEqual([
      { id: "kuhub", name: "KUHUB", state: "operational", mode: "http", checkedAt: new Date(now).toISOString() },
      { id: "eventflow", name: "EventFlow", state: "operational", mode: "health", checkedAt: new Date(now).toISOString() },
      { id: "ku-ai", name: "KU AI", state: "not-configured", mode: "unconfigured", checkedAt: null },
    ]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const safeOptions = { redirect: "manual", credentials: "omit", cache: "no-store", signal: expect.any(AbortSignal) };
    expect(fetcher).toHaveBeenCalledWith(catalogUrl, expect.objectContaining({ ...safeOptions, method: "HEAD" }));
    expect(fetcher).toHaveBeenCalledWith(eventFlowHealthUrl, expect.objectContaining({ ...safeOptions, method: "GET" }));
  });

  it("treats redirects as unverified and does not issue a follow-up request", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.redirect("https://unregistered.invalid/"));
    const service = new StatusService(fetcher);
    expect(await service.getStatus("eventflow")).toMatchObject({ state: "unknown" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(eventFlowHealthUrl, expect.objectContaining({ redirect: "manual" }));
  });

  it("bounds the probe deadline and returns unknown if it expires", async () => {
    const signal = AbortSignal.abort(new DOMException("test deadline", "TimeoutError"));
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(signal);
    const fetcher = vi.fn<typeof fetch>(async (_url, options) => {
      options?.signal?.throwIfAborted();
      throw new Error("Expected an aborted signal");
    });
    const service = new StatusService(fetcher);
    expect(await service.getStatus("eventflow")).toMatchObject({ state: "unknown" });
    expect(timeout).toHaveBeenCalledWith(2500);
    expect(fetcher).toHaveBeenCalledWith(eventFlowHealthUrl, expect.objectContaining({ signal }));
  });

  it("shares concurrent checks and refreshes after cache expiry", async () => {
    let currentTime = now;
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ ok: true }));
    const service = new StatusService(fetcher, () => currentTime);
    const simultaneous = await Promise.all([service.getStatus("eventflow"), service.getStatus("eventflow")]);
    expect(simultaneous[0]).toEqual(simultaneous[1]);
    currentTime += 29_999;
    expect((await service.getStatus("eventflow"))?.checkedAt).toBe(new Date(now).toISOString());
    expect(fetcher).toHaveBeenCalledTimes(1);
    currentTime += 1;
    expect((await service.getStatus("eventflow"))?.checkedAt).toBe(new Date(currentTime).toISOString());
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["degraded health", () => Response.json({ ok: false }), "degraded"],
    ["503 health", () => new Response(null, { status: 503 }), "unavailable"],
    ["other upstream server error", () => new Response(null, { status: 500 }), "degraded"],
    ["oversize body", () => Response.json({ ok: true, padding: "x".repeat(5000) }), "unknown"],
    ["malformed JSON", () => new Response("{broken"), "unknown"],
    ["unknown payload", () => Response.json({ status: "ok" }), "unknown"],
  ] as const)("reports %s without exposing the payload", async (_name, result, state) => {
    const service = new StatusService(async () => result());
    expect(await service.getStatus("eventflow")).toMatchObject({ state });
  });
});
