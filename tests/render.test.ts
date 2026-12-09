import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { CatalogCard } from "@/components/catalog";
import { JsonCatalogRepository } from "@/core/catalog";

it("escapes HTML-shaped catalog text in the server-rendered card", () => {
  const payload = '<img src=x onerror="alert(1)">';
  const project = new JsonCatalogRepository([{ id: "sample", name: "Public sample", description: payload }]).list()[0];
  const html = renderToStaticMarkup(createElement(CatalogCard, { project }));
  expect(html).toContain("&lt;img");
  expect(html).not.toContain("<img src=x");
});
