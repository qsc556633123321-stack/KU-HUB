import { getAssistantIntegration } from "@/core/assistant";
import {
  catalogQuerySchema,
  getEcosystem,
  getProduct,
  getProject,
  getStats,
  getUpdates,
  listProducts,
  listProjects,
} from "@/core/catalog";
import { getStatus, getStatuses } from "@/core/status";

const contentHeaders = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function success(data: unknown) {
  return Response.json({ data }, { headers: contentHeaders });
}

function failure(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status, headers: contentHeaders });
}

function notFound() {
  return failure(404, "not_found", "找不到要求的公開資源。");
}

function projectCollection(request: Request, list: typeof listProjects) {
  const query = new Map<string, string>();
  for (const [key, value] of new URL(request.url).searchParams) {
    if (query.has(key)) return failure(400, "invalid_query", "查詢參數重複。");
    query.set(key, value);
  }
  const parsed = catalogQuerySchema.safeParse(Object.fromEntries(query));
  if (!parsed.success) return failure(400, "invalid_query", "查詢參數無效。");
  return success(list(parsed.data));
}

export async function GET(request: Request, context: { params: Promise<{ segments: string[] }> }) {
  const { segments } = await context.params;
  const [version, collection, id] = segments;
  if (version !== "v1" || !collection || segments.length > 3) return notFound();

  try {
    switch (collection) {
      case "projects": {
        if (!id) return projectCollection(request, listProjects);
        const project = getProject(id);
        return project ? success(project) : notFound();
      }
      case "products": {
        if (!id) return projectCollection(request, listProducts);
        const product = getProduct(id);
        return product ? success(product) : notFound();
      }
      case "stats":
        return id ? notFound() : success(getStats());
      case "ecosystem":
        return id ? notFound() : success(getEcosystem());
      case "updates":
        return id ? notFound() : success(getUpdates());
      case "status": {
        if (!id) return success(await getStatuses());
        const service = await getStatus(id);
        return service ? success(service) : notFound();
      }
      case "assistant": {
        const integration = getAssistantIntegration();
        if (id === "status") {
          const { status, mode, message } = integration;
          return success({ status, mode, message });
        }
        return id === "capabilities" ? success(integration.capabilities) : notFound();
      }
      default:
        return notFound();
    }
  } catch {
    return failure(500, "temporarily_unavailable", "暫時無法提供資料，請稍後再試。");
  }
}
