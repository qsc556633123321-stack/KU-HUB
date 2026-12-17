import { sql } from "drizzle-orm";
import { getDb } from "@/platform/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = await getDb().execute(sql`select to_regclass('public.projects') is not null and to_regclass('public.admins') is not null and to_regclass('public.schema_migrations') is not null as ready`);
    if (result.rows[0]?.ready !== true) throw new Error("database");
    return Response.json({status:"ready"},{headers:{"Cache-Control":"no-store"}});
  } catch {
    return Response.json({status:"unavailable"},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
