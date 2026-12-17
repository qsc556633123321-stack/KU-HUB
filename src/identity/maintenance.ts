import { getPool } from "../platform/db";
import { retireMembers } from "./member";
import { deliver } from "./mail";
export async function maintain(force = false) {
  const db = await getPool().connect();
  const lock = 4210411;
  let acquired = false;
  try {
    acquired = (await db.query("select pg_try_advisory_lock($1) ok", [lock]))
      .rows[0].ok;
    if (!acquired) return { busy: true };
    for (let i = 0; i < 8; i++) if (!(await deliver())) break;
    const due = await db.query(
      "select 1 from ku_jobs where job='cleanup' and last_completed_at>now()-interval '1 hour'",
    );
    if (!force && due.rowCount) return { busy: false };
    const retired = await retireMembers();
    for (const table of ["ku_pending", "ku_grants", "ku_objects"])
      await db.query("delete from " + table + " where expires_at<=now()");
    await db.query("delete from sessions where expires_at<=now()");
    await db.query(
      "update ku_mail set payload=null,status='expired',lease=null where expires_at<=now() and payload is not null",
    );
    await db.query(
      "delete from ku_mail where created_at<now()-interval '30 days'",
    );
    await db.query(
      "delete from audit_logs where created_at<now()-interval '730 days'",
    );
    await db.query(
      "delete from member_events where created_at<now()-interval '730 days'",
    );
    await db.query(
      "insert into ku_jobs values('cleanup',now()) on conflict(job) do update set last_completed_at=now()",
    );
    return { retired };
  } finally {
    let failed = false;
    if (acquired)
      await db.query("select pg_advisory_unlock($1)", [lock]).catch(() => {
        failed = true;
      });
    db.release(failed);
  }
}
