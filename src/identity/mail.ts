import { getPool } from "../platform/db";
import { randomUUID } from "node:crypto";
import { open, seal, digest } from "./grants";
export async function notify(
  email: string,
  subject: string,
  body: string,
  url?: string,
) {
  const id = randomUUID();
  const payload = JSON.stringify({ email, subject, body, url });
  const challenge = url ? digest(new URL(url).hash.slice(7)) : null;
  const dedup = digest(payload + (url ? "" : Math.floor(Date.now() / 30000)));
  const result = await getPool().query(
    "insert into ku_mail(id,dedup,payload,challenge,expires_at) values ($1,$2,$3,$4,now()+case when $4::text is null then interval '24 hours' else interval '20 minutes' end) on conflict(dedup) do nothing returning id",
    [id, dedup, seal(payload, "mail:" + id), challenge],
  );
  if (result.rowCount && process.env.KU_MAILBOX) await deliver(id);
}
export async function deliver(id?: string) {
  const pool = getPool();
  const {
    rows: [job],
  } = await pool.query(
    `update ku_mail set lease=gen_random_uuid(),status='sending',next_at=now()+interval '3 minutes',attempts=attempts+1 where id=(
 select id from ku_mail where ($1::uuid is null or id=$1) and next_at<=now() and status in ('pending','retry','sending') order by next_at for update skip locked limit 1)
 returning id,lease,payload,attempts,expires_at>now() and (challenge is null or exists(select 1 from member_challenges where token_hash=ku_mail.challenge and expires_at>now())) valid`,
    [id],
  );
  if (!job) return false;
  const args = [job.id, job.lease];
  if (!job.valid) {
    await pool.query(
      "update ku_mail set payload=null,status='expired',lease=null where id=$1 and lease=$2",
      args,
    );
    return true;
  }
  try {
    const { email, subject, body, url } = JSON.parse(
      open(job.payload, "mail:" + job.id),
    );
    await send(email, subject, body, url, job.id);
  } catch {
    await pool.query(
      "update ku_mail set status=case when attempts>=5 then 'failed' else 'retry' end,failure='transport',next_at=now()+interval '30 seconds'*power(2,least(attempts-1,6)),lease=null where id=$1 and lease=$2",
      args,
    );
    return true;
  }
  await pool.query(
    "update ku_mail set status='sent',sent_at=now(),payload=null,lease=null,failure=null where id=$1 and lease=$2",
    args,
  );
  return true;
}
import nodemailer from "nodemailer";
export const escapeHtml = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
async function send(
  email: string,
  subject: string,
  body: string,
  url: string | undefined,
  id: string,
) {
  const text = [subject, body, url, "如非本人操作，請立即檢查帳號安全。"]
    .filter(Boolean)
    .join("\n\n");
  const html =
    '<article style="background:#101322;color:white;padding:32px;font:16px/1.8 sans-serif"><strong style="color:#adbcff">KU ID</strong><h2>' +
    escapeHtml(subject) +
    "</h2><p>" +
    escapeHtml(body) +
    "</p>" +
    (url
      ? '<a style="color:#cfcaff" href="' +
        escapeHtml(url) +
        '">前往 KU ID →</a>'
      : "") +
    "<p>如非本人操作，請立即檢查帳號安全。</p></article>";
  const local = process.env.KU_MAILBOX;
  if (
    local &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(local) &&
    process.env.KU_ORIGIN?.startsWith("http://127.0.0.1:")
  ) {
    const r = await fetch(local + "/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Mail-Key": process.env.KU_MAIL_KEY!,
      },
      body: JSON.stringify({ email, subject, body, url, text, html }),
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) throw Error("Mailbox unavailable");
    return;
  }
  if (!process.env.SMTP_URL?.startsWith("smtps://") || !process.env.KU_FROM)
    throw Error("Configure email");
  const smtp = new URL(process.env.SMTP_URL);
  smtp.searchParams.set("connectionTimeout", "10000");
  smtp.searchParams.set("greetingTimeout", "10000");
  smtp.searchParams.set("socketTimeout", "30000");
  await nodemailer.createTransport(smtp.href).sendMail({
    messageId: "<" + id + "@ku-id.local>",
    from: process.env.KU_FROM,
    to: email,
    subject,
    html,
    text,
  });
}
