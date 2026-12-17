import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  adminEmail, adminInput, authenticate, can, currentAdmin, listAdmins, listAudit, mutateAdmin,
  revokeSession, sameOrigin, sessionCookie, sessionOptions, verifyMutation, writeAdminAudit,
} from "@/platform/auth";
import { adminDistributionList, saveDistributionFile, saveExternalArtifact, saveRelease, setMediaStatus } from "@/platform/distribution";
import { StorageValidationError } from "@/platform/storage";
import { adminGet, adminList, ContentError, mutateContent } from "@/platform/content";

const contentResources = z.enum(["products", "announcements", "homepage", "settings"]);
const action = z.enum(["save", "publish", "draft", "archive", "trash", "restore"]);
const contentInput = z.object({ action, data: z.record(z.string(), z.unknown()).optional() }).strict();
const loginInput = z.object({ email: adminEmail, password: z.string().min(1).max(128),code:z.string().max(64).optional() }).strict();
type Context = { params: Promise<{ segments: string[] }> };

function response(requestId: string, data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Request-ID": requestId },
  });
}
function failure(requestId: string, status: number, message: string) {
  return response(requestId, { error: { code: status, message }, requestId }, status);
}

class InvalidBody extends Error {}
async function body(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json" || !request.body) {
    throw new InvalidBody();
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let content = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 98_304) throw new InvalidBody();
      content += decoder.decode(value, { stream: true });
    }
    return JSON.parse(content + decoder.decode()) as unknown;
  } catch {
    throw new InvalidBody();
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

export async function GET(request: Request, context: Context) {
  const requestId = randomUUID();
  try {
    const admin = await currentAdmin();
    if (!admin) return failure(requestId, 401, "請先登入。");
    const [resource, id, extra] = (await context.params).segments;
    if (extra) return failure(requestId, 404, "找不到資源。");
    if (resource === "admins" && !id && can(admin.role, "manage-admins")) {
      return response(requestId, { data: await listAdmins() });
    }
    if (resource === "audit" && !id && can(admin.role, "publish")) {
      return response(requestId, { data: await listAudit() });
    }
    if ((resource === "releases" || resource === "media") && !id) {
      return response(requestId, { data: await adminDistributionList(resource) });
    }
    const parsed = contentResources.safeParse(resource);
    if (!parsed.success) return failure(requestId, 404, "找不到資源。");
    const query = new URL(request.url).searchParams;
    const data = id ? await adminGet(parsed.data, id) :
      await adminList(parsed.data, (query.get("q") ?? "").slice(0, 100), Math.min(10_000, Math.max(1, Number(query.get("page")) || 1)));
    return data ? response(requestId, { data }) : failure(requestId, 404, "找不到資源。");
  } catch {
    return failure(requestId, 503, "暫時無法提供管理服務。");
  }
}

export async function POST(request: Request, context: Context) {
  const requestId = randomUUID();
  if (!sameOrigin(request)) return failure(requestId, 403, "無法驗證請求來源。");
  try {
    const [resource, id, extra] = (await context.params).segments;
    if (extra) return failure(requestId, 404, "找不到資源。");
    if (resource === "login" && !id) {
      const input = loginInput.safeParse(await body(request));
      if (!input.success) return failure(requestId, 400, "請輸入有效的帳號與密碼。");
      const result = await authenticate(input.data.email, input.data.password,input.data.code);
      if(result.kind==='setup'||result.kind==='challenge')return response(requestId,{data:result},202);
      await writeAdminAudit({
        actorId: result.kind === "authenticated" ? result.admin.id : undefined,
        targetId: result.kind === "authenticated" ? result.admin.id : "",
        action: "login", targetType: "admin", summary: "管理員登入",
        outcome: result.kind === "authenticated" ? "success" : "failure", requestId,
      });
      if (result.kind === "limited") return failure(requestId, 429, "登入嘗試過多，請稍後重試。");
      if (result.kind === "invalid") return failure(requestId, 401, "帳號或密碼無效。");
      const resultResponse = response(requestId, { data: { authenticated: true,codes:result.codes } });
      resultResponse.cookies.set(sessionCookie, result.token, sessionOptions);
      return resultResponse;
    }

    const admin = await currentAdmin();
    if (!admin) return failure(requestId, 401, "請先登入。");
    if (!verifyMutation(request, admin.csrf)) return failure(requestId, 403, "無法驗證操作請求。");
    if (resource === "logout" && !id) {
      await revokeSession();
      const result = response(requestId, { data: { authenticated: false } });
      result.cookies.set(sessionCookie, "", { ...sessionOptions, maxAge: 0 });
      return result;
    }
    if (resource === "admins") {
      if (!admin.freshMfa) return failure(requestId,403,"請重新登入完成管理員雙重驗證。");
      if (!can(admin.role, "manage-admins")) return failure(requestId, 403, "權限不足。");
      if (id && !z.uuid().safeParse(id).success) return failure(requestId, 404, "找不到資源。");
      const input = adminInput.safeParse(await body(request));
      if (!input.success) return failure(requestId, 400, "管理員資料格式無效。");
      const result = await mutateAdmin(admin.id, requestId, id, input.data);
      if (result.status !== 200) return failure(requestId, result.status, result.status === 409 ?
        "至少須保留一名有效 Owner。" : "無法儲存管理員資料。");
      return response(requestId, { data: result.admin });
    }

    if (["releases", "artifacts", "media"].includes(resource)) {
      if (!can(admin.role, "publish")) return failure(requestId, 403, "權限不足。");
      const query = new URL(request.url).searchParams;
      let record;
      if (resource === "releases") {
        const fields = z.record(z.string(), z.unknown()).parse(await body(request));
        const { action: operation, ...data } = fields;
        record = await saveRelease({ ...data, status: operation === "withdraw" ? "archived" :
          operation === "publish" ? "published" : data.status }, id);
      } else if (resource === "media" && id) {
        const fields = z.object({ action, alt: z.string().max(500).optional(), status: z.enum(["draft", "published", "archived"]).optional() }).strict().parse(await body(request));
        const status = fields.action === "archive" || fields.action === "trash" ? "archived" :
          fields.action === "publish" ? "published" : fields.action === "restore" ? "draft" : fields.status ?? "draft";
        record = await setMediaStatus(id, status, fields.alt);
      } else if (resource === "artifacts" && id === "external") {
        record = await saveExternalArtifact(await body(request));
      } else if (!id && request.body && (resource === "media" || resource === "artifacts")) {
        record = await saveDistributionFile(resource, Object.fromEntries(query), request.body);
      } else return failure(requestId, 404, "找不到資源。");
      await writeAdminAudit({ actorId: admin.id, action: "save", targetType: resource, targetId: record.id,
        summary: "更新版本或媒體資料", outcome: "success", requestId });
      return response(requestId, { data: { id: record.id } });
    }

    const resourceCheck = contentResources.safeParse(resource);
    if (!resourceCheck.success) return failure(requestId, 404, "找不到資源。");
    if (!can(admin.role, "edit")) return failure(requestId, 403, "權限不足。");
    const input = contentInput.safeParse(await body(request));
    if (!input.success) return failure(requestId, 400, "內容格式無效。");
    const draftOnly = !can(admin.role, "publish");
    if (draftOnly && (["homepage", "settings"].includes(resource) || input.data.action !== "save")) {
      return failure(requestId, 403, "權限不足。");
    }
    const result = await mutateContent({ resource: resourceCheck.data, id, ...input.data, actorId: admin.id, requestId, draftOnly });
    return response(requestId, { data: result });
  } catch (error) {
    if (error instanceof StorageValidationError) return failure(requestId, error.status, error.message);
    if (error instanceof z.ZodError) return failure(requestId, 400, "資料格式無效。");
    if (error instanceof InvalidBody) return failure(requestId, 400, "請求內容無效。");
    if (error instanceof ContentError && error.status >= 400 && error.status < 500) {
      return failure(requestId, error.status, error.message);
    }
    return failure(requestId, 503, "暫時無法完成管理操作。");
  }
}
