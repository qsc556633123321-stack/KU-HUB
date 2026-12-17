import { currentAdmin } from "@/platform/auth";
import { publicMedia } from "@/platform/distribution";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const preview = new URL(request.url).searchParams.get("preview") === "1";
    return await publicMedia(id, preview && Boolean(await currentAdmin()),Number(new URL(request.url).searchParams.get("width")));
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
