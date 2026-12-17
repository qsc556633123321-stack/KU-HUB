import type { NextRequest } from "next/server";
import { getPublicCatalog } from "@/platform/content";

export async function GET(request: NextRequest) {
  const ids = request.nextUrl.searchParams.getAll("id");
  const id = ids[0];
  const valid = ids.length === 1 && /^[a-z0-9][a-z0-9-]{0,79}$/.test(id) && (await getPublicCatalog()).getProject(id);
  const location = valid ? `/projects/${encodeURIComponent(id)}` : "/projects";
  return new Response(null, { status: valid ? 308 : 307, headers: { Location: location } });
}
