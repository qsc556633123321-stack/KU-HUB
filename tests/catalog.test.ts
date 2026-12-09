import { describe, expect, it } from "vitest";
import { catalog, createCatalog, JsonCatalogRepository } from "@/core/catalog";

const originalIds = [
  "eventflow", "online-rpg", "discord-music-bot", "field-dispatch-assistant",
  "multi-llm-router", "tw-stock-dashboard", "unity-idle-rpg",
];
const addedIds = ["discord-auto-bot", "auto-quest-translate-translations", "kuhub"];

describe("public catalog", () => {
  it("preserves existing links by ID and contains the three additional approved projects", () => {
    const records = catalog.listProjects();
    const ids = records.map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining([...originalIds, ...addedIds]));
    expect(new Set(ids).size).toEqual(ids.length);
    expect(records.every(({ visibility }) => visibility === "public")).toBe(true);
    expect(catalog.getProject("eventflow")).toMatchObject({
      version: "V3.0.0", status: "正式上線", production: "https://eventflow.kuhub.net/",
    });
    expect(catalog.getProduct("ku-ai")?.id).toBe("discord-auto-bot");
    expect(catalog.getProject("discord-auto-bot")?.productSlug).toBe("ku-ai");
    expect(catalog.getProject("field-dispatch-assistant")).toMatchObject({
      sourceVisibility: "unconfirmed", github: "",
    });
  });

  it("computes statistics from the same collections exposed to readers", () => {
    const projects = catalog.listProjects();
    const products = catalog.listProducts();
    expect(catalog.getStats()).toEqual({
      projectCount: projects.length,
      productCount: products.length,
      domainCount: catalog.getEcosystem().length,
      featuredCount: projects.filter(({ featured }) => featured).length,
      liveCount: products.filter(({ production, status }) => production && status === "正式上線").length,
      labCount: catalog.listLabs().length,
    });
    expect(catalog.getEcosystem().flatMap(({ projects }) => projects).map(({ id }) => id).sort())
      .toEqual(projects.map(({ id }) => id).sort());
  });

  it("combines query filters and sorts dated projects with undated projects last", () => {
    expect(catalog.listProjects({ q: "ＥＶＥＮＴＦＬＯＷ sqlite", category: "Web App" }).map(({ id }) => id))
      .toEqual(["eventflow"]);
    expect(catalog.listProjects({ q: "eventflow", status: "測試中" })).toEqual([]);
    for (const sort of ["newest", "oldest"] as const) {
      const records = catalog.listProjects({ sort });
      const dates = records.map(({ lastUpdated }) => lastUpdated).filter(Boolean);
      const expected = [...dates].sort();
      if (sort === "newest") expected.reverse();
      expect(dates).toEqual(expected);
      expect(records.slice(dates.length).every(({ lastUpdated }) => !lastUpdated)).toBe(true);
    }
  });

  it("supports the original record shape and never exposes a non-public source URL", () => {
    const legacy = {
      id: "legacy", name: "Legacy", category: "Web App", description: "summary",
      longDescription: "details", version: "2.0", status: "正式上線",
      technologies: ["JavaScript"], image: "", github: "https://example.com/repo",
      demo: "https://example.com/demo", featured: true, lastUpdated: "2025-01-02",
    };
    const legacyCatalog = createCatalog(new JsonCatalogRepository([
      legacy, { ...legacy, id: "closed-source", sourceVisibility: "private" },
    ]));
    expect(legacyCatalog.getProject("legacy")).toMatchObject({
      ...legacy, domain: "Web App", visibility: "public", sourceVisibility: "public",
      features: [], screenshots: [], production: legacy.demo,
    });
    expect(legacyCatalog.getProject("closed-source")).toMatchObject({
      github: "", links: { github: "" }, sourceVisibility: "private",
    });
  });

  it.each([
    [{ id: "same", name: "One" }, { id: "same", name: "Two" }],
    [{ id: "hidden", name: "Hidden", visibility: "private" }],
    [{ id: "private-meta", name: "Private meta", token: "synthetic" }],
    [{ id: "bad-url", name: "Bad", github: "javascript:void(0)" }],
    [{ id: "bad-date", name: "Bad date", lastUpdated: "2025-02-30" }],
  ].map((input) => [input]))("rejects invalid public catalog input %#", (input) => {
    expect(() => new JsonCatalogRepository(input)).toThrow();
  });
});
