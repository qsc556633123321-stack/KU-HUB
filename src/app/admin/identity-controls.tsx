"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export type ClientInfo = {
  id: string;
  name: string;
  product: string; environment:string;platform:string;
  kind: string;
  redirects: string[];
  logouts: string[];
  scopes: string[];
  enabled: boolean;
};
const labels = {
  suspend: "暫停帳號",
  resume: "解除暫停",
  logout: "登出所有裝置",
  revoke: "撤銷工作階段",
  reset: "寄送密碼重設信",
  create: "建立應用程式",
  edit: "儲存設定並撤銷舊授權",
  rotate: "輪替密鑰並撤銷舊授權",
  disable: "永久停用並撤銷授權",
};
type Operation = keyof typeof labels;

export default function Controls({
  csrf,
  id,
  session,
  client,
  status,
}: {
  csrf: string;
  id?: string;
  session?: string;
  client?: ClientInfo;
  status?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [secret, setSecret] = useState("");
  const [action, choose] = useState<Operation>(
    session ? "revoke" : status ? "logout" : client ? "edit" : "create",
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = new FormData(form);
    const lines = (key: string) =>
      String(values.get(key))
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean);
    setNotice("");
    setSecret("");
    setBusy(true);
    try {
      const response = await fetch("/api/admin/identity", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({
          ...Object.fromEntries(values),
          action,
          id: id ?? values.get("id"),
          session,
          confirm: values.has("confirm"),
          redirects: lines("redirects"),
          logouts: lines("logouts"),
          scopes: values.getAll("scopes"),
        }),
      });
      const result = await response.json();
      if (!response.ok)
        return setNotice(result.error ?? "操作失敗，請重新整理。");
      setNotice(labels[action] + "完成。");
      setSecret(result.data?.secret ?? "");
      form.reset();
      router.refresh();
    } catch {
      setNotice("無法確認結果，請檢查連線及稽核紀錄。");
    } finally {
      setBusy(false);
    }
  }
  const actions: Operation[] = session
    ? ["revoke"]
    : status
      ? [
          "logout",
          ...(status === "active"
            ? (["suspend", "reset"] as const)
            : status === "suspended"
              ? (["resume"] as const)
              : []),
        ]
      : client
        ? [
            "edit",
            "disable",
            ...(client.kind === "web" ? (["rotate"] as const) : []),
          ]
        : ["create"];
  return (
    <form className="admin-form" onSubmit={submit}>
      <fieldset disabled={busy}>
        {actions.length > 1 && (
          <label>
            操作
            <select
              value={action}
              onChange={(e) => {
                choose(e.target.value as Operation);
                setSecret("");
                setNotice("");
              }}
            >
              {actions.map((a) => (
                <option key={a} value={a}>
                  {labels[a]}
                </option>
              ))}
            </select>
          </label>
        )}
        {(action === "create" || action === "edit") && (
          <>
            <label>
              Client ID
              <input
                name="id"
                required
                defaultValue={client?.id}
                readOnly={!!client}
                pattern="[A-Za-z0-9_\-]{1,100}"
              />
            </label>
            <label>
              產品識別碼（建立後固定）
              <input
                name="product"
                required
                defaultValue={client?.product}
                readOnly={!!client}
                pattern="[A-Za-z0-9_\-]{1,100}"
              />
            </label>
            <label>
              應用程式名稱
              <input
                name="name"
                required
                maxLength={100}
                defaultValue={client?.name}
              />
            </label>
            <label>環境（建立後固定）<select name="environment" disabled={!!client} defaultValue={client?.environment||"production"}><option>production</option><option>staging</option><option>development</option></select></label>
            <label>平台（小寫英文，建立後固定）<input name="platform" readOnly={!!client} defaultValue={client?.platform||"web"} required/></label>
            {client ? (
              <input type="hidden" name="kind" value={client.kind} />
            ) : (
              <label>
                類型
                <select name="kind">
                  <option value="web">Web · 機密</option>
                  <option value="public">Web · 公開</option>
                  <option value="native">原生應用</option>
                </select>
              </label>
            )}
            <label>
              登入回呼 URI（HTTPS 或本機迴路，每行一筆）
              <textarea
                name="redirects"
                required
                defaultValue={client?.redirects.join("\n")}
              />
            </label>
            <label>
              登出回呼 URI（每行一筆）
              <textarea
                name="logouts"
                defaultValue={client?.logouts.join("\n")}
              />
            </label>
            <div className="admin-actions">
              可申請範圍{" "}
              {["openid", "profile", "email","ku_access"].map((scope) => (
                <label key={scope}>
                  <input
                    type="checkbox"
                    name="scopes"
                    value={scope}
                    required={scope === "openid"}
                    defaultChecked={
                      scope === "openid" || client?.scopes.includes(scope)
                    }
                  />
                  {scope}
                </label>
              ))}
            </div>
          </>
        )}
        <label>
          操作理由（將保留於稽核紀錄，請勿填入機密）
          <input required name="reason" minLength={3} maxLength={180} />
        </label>
        <label>
          管理員密碼
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
          />
        </label>
        <div>
          <label style={{ display: "inline" }}>
            <input type="checkbox" key={action} name="confirm" required />{" "}
            確認「{labels[action]}」
          </label>
        </div>
        <button className="admin-primary">
          {busy ? "處理中…" : labels[action]}
        </button>
      </fieldset>
      <p role="status">{notice}</p>
      {secret && (
        <section className="admin-panel">
          <h2>密鑰僅顯示一次</h2>
          <p>請立即儲存至安全位置，再關閉此區塊。</p>
          <p className="admin-preview">
            <code>{secret}</code>
          </p>
          <button type="button" onClick={() => setSecret("")}>
            關閉
          </button>
        </section>
      )}
    </form>
  );
}
