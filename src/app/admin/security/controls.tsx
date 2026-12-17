"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
export default function Controls({ csrf, id }: { csrf: string; id?: string }) {
  const router = useRouter(),
    [pending, start] = useState(false),
    [msg, set] = useState(""),
    [codes, save] = useState<string[]>([]);
  const label = id ? "撤銷工作階段" : "重新產生復原碼";
  return (
    <details>
      <summary>{label}</summary>
      <form
        className="admin-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          start(true);
          set("");
          save([]);
          try {
            const r = await fetch("/api/admin/security", {
              method: "POST",
              headers: {
                "X-CSRF-Token": csrf,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                ...Object.fromEntries(new FormData(form)),
                id,
              }),
            });
            const body = await r.json();
            if (!r.ok) throw Error();
            save(body.codes || []);
            form.reset();
            set("已完成");
            router.refresh();
          } catch {
            set("操作失敗，請確認密碼、驗證碼與工作階段後重試。");
          } finally {
            start(false);
          }
        }}
      >
        <label>
          目前密碼
          <input
            required
            type="password"
            name="password"
            autoComplete="current-password"
          />
        </label>
        {!id && (
          <label>
            驗證碼或復原碼
            <input required name="code" autoComplete="one-time-code" />
          </label>
        )}
        <label>
          操作原因
          <input name="reason" minLength={3} maxLength={120} required />
        </label>
        <label>
          <input name="confirm" type="checkbox" required /> 確認{label}
        </label>
        <button disabled={pending} className="admin-primary">
          {label}
        </button>
        <p role="status">{msg}</p>
        {codes.length > 0 && (
          <div style={{ overflowWrap: "anywhere" }}>
            請立即離線保存。舊復原碼已失效。
            {codes.map((c) => (
              <p key={c}>
                <code>{c}</code>
              </p>
            ))}
          </div>
        )}
      </form>
    </details>
  );
}
