import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getPublic } from "@/app/api/[...segments]/route";
import { GET as getHealth } from "@/app/api/health/route";
import { assistantAdapter } from "@/core/assistant";
import * as status from "@/core/status";

vi.mock("@/platform/content", async () => {
  const {catalog} = await import("@/core/catalog");
  return {getPublicCatalog: async () => catalog};
});

afterEach(() => vi.restoreAllMocks());

function getApi(path: string, segments: string[]) {
  const request = new Request("https://kuhub.example/api/" + path);
  return getPublic(request, { params: Promise.resolve({ segments }) });
}

describe("public API v1", () => {
  it("returns catalog and details through a consistent envelope", async () => {
    const overview = await getApi("v1/projects?q=eventflow&sort=newest", ["v1", "projects"]);
    expect(overview.status).toBe(200);
    expect(overview.headers.get("cache-control")).toBe("no-store");
    expect(overview.headers.get("content-type")).toContain("application/json");
    expect(overview.headers.get("x-content-type-options")).toBe("nosniff");
    const { data } = await overview.json();
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ id: "eventflow", visibility: "public" });

    const product = await getApi("v1/products/ku-ai", ["v1", "products", "ku-ai"]);
    expect(product.status).toBe(200);
    expect(await product.json()).toMatchObject({ data: { id: "discord-auto-bot", productSlug: "ku-ai" } });
  });

  it.each([
    "sort=unexpected", "q=first&q=second", "visibility=private", "unknown=1",
    "status=bogus", "q=" + "a".repeat(161),
  ])("rejects invalid collection query %s", async (query) => {
    const response = await getApi("v1/projects?" + query, ["v1", "projects"]);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_query" } });
  });

  it.each([
    ["v2", "projects"],
    ["v1", "unrecognized"],
    ["v1", "projects", "missing-project"],
    ["v1", "projects", "eventflow", "extra"],
    ["v1", "assistant", "messages"],
  ].map((segments) => [segments]))("returns controlled 404 for unknown route %#", async (segments) => {
    const response = await getApi(segments.join("/"), segments);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
  });

  it("returns a sanitized failure if the upstream status service throws", async () => {
    vi.spyOn(status, "getStatuses").mockRejectedValue(new Error("synthetic internal detail"));
    const response = await getApi("v1/status", ["v1", "status"]);
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toMatchObject({ error: { code: "temporarily_unavailable" } });
    expect(JSON.stringify(body)).not.toContain("synthetic internal detail");
  });

  it("reports the assistant contract without outbound calls or simulated chat", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch");
    const statusResponse = await getApi("v1/assistant/status", ["v1", "assistant", "status"]);
    expect(await statusResponse.json()).toMatchObject({ data: { status: "not-configured", mode: "contract-only" } });
    const capabilities = await getApi("v1/assistant/capabilities", ["v1", "assistant", "capabilities"]);
    const { data } = await capabilities.json();
    expect(data.length).toBeGreaterThan(0);
    expect(data.every((item: { status: string }) => item.status === "unavailable")).toBe(true);
    expect(await assistantAdapter.request({
      kind: "send-message",
      context: { sessionId: "test", scope: { kind: "public-catalog" }, requestId: "test" },
      text: "A simulated client request",
    })).toEqual({ ok: false, code: "assistant-not-configured" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("can report local process health independently from upstream probes", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch");
    const response = getHealth();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { status: "ok" } });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
