import {accessRequest,identify} from "@/access/http"
import {privateFiles,personalLatest,manifest} from "@/access/releases"
export async function POST(request: Request,context:{params:Promise<{segments:string[]}>}){
 const [v,...path]=(await context.params).segments
 return v==="v1"?accessRequest(request,path):new Response(null,{status:404})
}
import { getAssistantIntegration } from "@/core/assistant";
import { catalogQuerySchema, type CatalogQuery } from "@/core/catalog";
import { getStatus, getStatuses } from "@/core/status";
import { can, currentAdmin } from "@/platform/auth";
import { getPublicCatalog } from "@/platform/content";
import { listReleases, latestRelease, downloadArtifact } from "@/platform/distribution";

function json(body: unknown, id: string, status = 200) {
  return Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Request-ID":id}});
}

export async function GET(request: Request, context: { params: Promise<{segments:string[]}> }) {
  const requestId = crypto.randomUUID();
  const success = (data:unknown, extra?:unknown) => json({data,...(extra ? {pagination:extra} : {})},requestId);
  const failure = (status:number, code:string, message:string) => json({error:{code,message}},requestId,status);
  const absent = () => failure(404,"not_found","找不到要求的公開資源。");
  const [version, collection, id, action, ...unexpected] = (await context.params).segments;
  if (version !== "v1" || !collection || unexpected.length) return absent();
  const params = new URL(request.url).searchParams;
  if(collection==="me"&&!action||collection==="products"&&id&&(action==="features"||action==="access"))return accessRequest(request,(await context.params).segments.slice(1))

  try {
    if (collection === "assistant" && !action) {
      const {status,mode,message,capabilities} = getAssistantIntegration();
      return id === "status" ? success({status,mode,message}) : id === "capabilities" ? success(capabilities) : absent();
    }
    if (collection === "status" && !action) {
      const data = id ? await getStatus(id) : await getStatuses();
      return data ? success(data) : absent();
    }
    if (collection === "downloads" && id && !action) {
      const admin = await currentAdmin();
      const viewer=await identify(request)
      const permitted=viewer&&(await privateFiles(request,viewer,id))[0]
      const response = await downloadArtifact(id, Boolean(admin && can(admin.role,"publish")),permitted?.sha256);
      response.headers.set("X-Request-ID",requestId);
      return response;
    }
    if (collection === "products" && id && action) {
      const admin = params.get("channel") && params.get("channel") !== "stable" ? await currentAdmin() : null;
      const internal = Boolean(admin && can(admin.role,"publish"));
      if (action === "releases") return success(await listReleases(id,params,internal));
      if (action === "latest") {
        const personal=await personalLatest(request,id,params)
        if(personal)return success({...personal,manifest:manifest(personal)})
        const release = await latestRelease(id,params,internal);
        return release ? success({product:id,...release,...release.artifacts[0],id:release.id,manifest:manifest({product:id,...release})}) : absent();
      }
      return absent();
    }
    if (action || !["products","projects","stats","ecosystem","updates"].includes(collection)) return absent();
    if (collection === "products" || collection === "projects") {
      if (id) {
        const catalog = await getPublicCatalog();
        const entry = collection === "products" ? catalog.getProduct(id) : catalog.getProject(id);
        return entry ? success(entry) : absent();
      }
      const values = new Map<string,string>();
      for (const [key,value] of params) {
        if (values.has(key)) return failure(400,"invalid_query","查詢參數重複。");
        values.set(key,value);
      }
      const pageValue = values.get("page");
      const sizeValue = values.get("pageSize");
      values.delete("page"); values.delete("pageSize");
      const parsed = catalogQuerySchema.safeParse(Object.fromEntries(values));
      if (!parsed.success || [pageValue,sizeValue].some((value)=>value!==undefined && !/^[1-9]\d{0,3}$/.test(value))) return failure(400,"invalid_query","查詢參數無效。");
      const catalog = await getPublicCatalog();
      const list = (query:CatalogQuery) => collection === "products" ? catalog.listProducts(query) : catalog.listProjects(query);
      const entries = list(parsed.data);
      if (!pageValue && !sizeValue) return success(entries.slice(0,100));
      const page = Number(pageValue || 1);
      const pageSize = Math.min(Number(sizeValue || 20),100);
      return success(entries.slice((page-1)*pageSize,page*pageSize),{page,pageSize,total:entries.length});
    }
    if (id) return absent();
    const catalog = await getPublicCatalog();
    if (collection === "stats") return success(catalog.getStats());
    if (collection === "ecosystem") return success(catalog.getEcosystem());
    return success(catalog.getUpdates());
  } catch (error) {
    if (error instanceof Error && "status" in error && error.status === 400) return failure(400,"invalid_query","查詢參數無效。");
    return failure(503,"temporarily_unavailable","暫時無法提供資料，請稍後再試。");
  }
}
