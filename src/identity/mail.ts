import nodemailer from "nodemailer";
export const escapeHtml = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export async function notify(
  email: string,
  subject: string,
  body: string,
  url?: string,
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
  await nodemailer
    .createTransport(process.env.SMTP_URL)
    .sendMail({ from: process.env.KU_FROM, to: email, subject, html, text });
}
