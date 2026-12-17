"use client";

import { useRouter } from "next/navigation";
import { Markdown } from "@/components/markdown";
import { useRef, useState, type FormEvent } from "react";

type EditorField = {
  key: string; label: string; type?: "text" | "email" | "password" | "textarea" | "url" | "number" | "boolean" | "list" | "datetime-local";
  choices?: readonly string[]; required?: boolean;
};

async function send(url: string, payload?: unknown, csrf?: string, file?: File) {
  const headers = new Headers();
  if (csrf) headers.set("X-CSRF-Token", csrf);
  if (!file && payload !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(url, { method: "POST", headers, body: file ?? (payload === undefined ? undefined : JSON.stringify(payload)) });
  if (response.ok) return await response.json() as { data?: { id?: string;kind?:string;codes?:string[];qr?:string } };
  const result = await response.json().catch(() => null) as { error?: { message?: string } } | null;
  throw new Error(result?.error?.message || "操作未完成，請稍後再試。");
}

export function Login() {
  const router = useRouter();
  const [qr,setQr]=useState(''),[challenge,ask]=useState(false),[codes,save]=useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage("");
    const data = new FormData(event.currentTarget);
    try {
      const {data:result}=await send("/api/admin/login", { email: data.get("email"), password: data.get("password"), code:data.get("code")||undefined });
      if(result?.kind){setQr(result.qr||"");ask(true);setPending(false);return}
      if(result?.codes){save(result.codes);setPending(false);return}
      router.replace("/admin");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "暫時無法登入。");
      setPending(false);
    }
  }
  if(codes.length)return <div style={{overflowWrap:"anywhere"}}><h2>保存一次性復原碼</h2><p>僅顯示一次，請妥善離線保管。</p>{codes.map(c=><p key={c}><code>{c}</code></p>)}<button className="admin-primary" onClick={()=>{router.replace("/admin");router.refresh()}}>已保存，繼續</button></div>
  return <form className="admin-form" onSubmit={submit}>
    <label>電子郵件<input type="email" name="email" autoComplete="username" maxLength={254} required /></label>
    <label>密碼<input type="password" name="password" autoComplete="current-password" maxLength={128} required /></label>
    {qr&&<div><p>請在十分鐘內以驗證器掃描 QR Code，再輸入六位數驗證碼。</p>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={qr} style={{maxWidth:"100%"}} alt="管理員 MFA QR Code"/></div>}
    {challenge&&<label>驗證碼或一次性復原碼<input name="code" required autoComplete="one-time-code" maxLength={64}/></label>}
    <button className="admin-primary" disabled={pending}>{pending ? "登入中…" : "登入"}</button>
    <p role="alert">{message}</p>
  </form>;
}

export function Logout({ csrf }: { csrf: string }) {
  const router = useRouter();
  const [status, setStatus] = useState("");
  return <><button type="button" onClick={async () => {
    try {
      await send("/api/admin/logout", undefined, csrf);
      router.replace("/admin/login");
      router.refresh();
    } catch {
      setStatus("無法登出，請重試。");
    }
  }}>登出</button>{status && <p role="alert">{status}</p>}</>;
}

function initialValue(field: EditorField, initial: Record<string, unknown>) {
  const existing = initial[field.key];
  if (field.type === "password") return "";
  if (Array.isArray(existing)) return existing.join(", ");
  if (typeof existing === "string") {
    if (field.type === "datetime-local" && existing) {
      // Show the saved date in Taipei time while the editor submits an explicit offset.
      const parsed = new Date(existing);
      if (Number.isFinite(parsed.getTime())) return new Date(parsed.getTime() + 8 * 3600_000).toISOString().slice(0, 16);
    }
    return existing;
  }
  return typeof existing === "number" ? String(existing) : "";
}

export function Editor({ csrf, resource, id, fields, initial, actions, editable }: {
  csrf: string; resource: string; id?: string; fields: readonly EditorField[];
  initial: Record<string, unknown>; actions: readonly string[]; editable: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<Record<string, unknown> | null>(null);
  const [pending, setPending] = useState(false);
  const submitted = useRef(false);
  const announcementId = useRef<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitted.current) return;
    const form = new FormData(event.currentTarget);
    const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const action = button?.value ?? "save";
    const data: Record<string, unknown> = {};
    for (const field of fields) {
      if (field.type === "password" && action === "preview") continue;
      const value = String(form.get(field.key) ?? "").trim();
      if (field.type === "password") {
        const password = String(form.get(field.key) ?? "");
        if (password) data[field.key] = password;
      } else if (field.type === "boolean") data[field.key] = form.has(field.key);
      else if (field.type === "number") data[field.key] = value ? Number(value) : 0;
      else if (field.type === "list") data[field.key] = value.split(",").map((item) => item.trim()).filter(Boolean);
      else if (field.type === "datetime-local") data[field.key] = value ? new Date(`${value}:00+08:00`).toISOString() : "";
      else if (value || field.key !== "href") data[field.key] = value;
    }
    if (action === "preview") {
      setPreview(data);
      return;
    }
    submitted.current = true;
    setPending(true);
    setMessage("");
    try {
      if (!id && resource === "announcements" && !announcementId.current) announcementId.current = crypto.randomUUID();
      const targetId = id ?? announcementId.current;
      const url = `/api/admin/${resource}${targetId ? `/${encodeURIComponent(targetId)}` : ""}`;
      const result = await send(url, ["admins", "media", "releases"].includes(resource) ? { ...data, action } :
        { action, ...(action === "save" || action === "publish" ? { data } : {}) }, csrf);
      setMessage("操作已完成。");
      if (!id && result.data?.id) router.push("/admin/" + resource + "?edit=" + encodeURIComponent(result.data.id));
      else router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "操作失敗。");
    } finally {
      submitted.current = false;
      setPending(false);
    }
  }

  return <form className="admin-form" onSubmit={submit}>
    <fieldset disabled={!editable || pending}>
      {fields.map((field) => {
        const value = initialValue(field, initial);
        return <label key={field.key}>{field.label}
          {field.type === "boolean" ? <input type="checkbox" name={field.key} defaultChecked={initial[field.key] === true} /> :
            field.choices ? <select name={field.key} defaultValue={value || field.choices[0]}>{field.choices.map((choice) => <option key={choice}>{choice}</option>)}</select> :
              ["textarea", "list"].includes(field.type ?? "") ? <textarea name={field.key} defaultValue={value} required={field.required} /> :
                <input name={field.key} type={field.type ?? "text"} defaultValue={value}
                  readOnly={field.key === "id" && Boolean(id)} required={field.required}
                  autoComplete={field.type === "password" ? "new-password" : undefined} />}
        </label>;
      })}
      <div className="admin-actions">
        {actions.map((item) => <button name="action" value={item} key={item} className={item === "save" ? "admin-primary" : ""}
          formNoValidate={!["save", "publish", "preview"].includes(item)}>
          {{ save: "儲存", publish: "發布", draft: "取消發布", archive: "封存", trash: "移至回收桶", restore: "還原", preview: "預覽", withdraw: "撤回" }[item] ?? item}
        </button>)}
      </div>
    </fieldset>
    {message && <p role="status">{message}</p>}
    {preview && <section className="admin-preview">
      <h2>{String(preview.name ?? preview.title ?? "內容預覽")}</h2>
      <p>{String(preview.description ?? "")}</p>
      {typeof preview.mediaId === "string" && /^[a-f0-9-]{36}$/.test(preview.mediaId) && <figure className="admin-media-preview">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={"/api/files/" + preview.mediaId + "?preview=1"} alt="封面預覽" />
      </figure>}
      <Markdown value={String(preview.longDescription ?? preview.body ?? "")} />
      <button type="button" onClick={() => setPreview(null)}>關閉預覽</button>
    </section>}
  </form>;
}

export function Upload({ csrf, kind }: { csrf: string; kind: "media" | "artifacts" }) {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [external, setExternal] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const file = data.get("file");
    if (!external && (!(file instanceof File) || !file.size)) return;
    const query = new URLSearchParams({ name: file instanceof File ? file.name : "" });
    for (const [key, value] of data.entries()) if (typeof value === "string" && value) query.set(key, value);
    setPending(true);
    setStatus("上傳中…");
    try {
      await send("/api/admin/" + kind + (external ? "/external" : "?" + query.toString()),
        external ? Object.fromEntries(query) : undefined, csrf, !external && file instanceof File ? file : undefined);
      setStatus("檔案已上傳。可從媒體清單複製識別碼。");
      router.refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "上傳失敗。");
    } finally {
      setPending(false);
    }
  }
  return <form onSubmit={submit} className="admin-form">
    {kind === "artifacts" && <label>官方商店連結<input type="checkbox" checked={external} onChange={(event) => setExternal(event.currentTarget.checked)} /></label>}
    {external ? <><label>顯示名稱<input name="name" required /></label><label>商店網址<input name="url" type="url" required /></label></> :
      <label>檔案<input required type="file" name="file" accept={kind === "media" ? "image/png,image/jpeg,image/webp" : ".exe,.zip,.msi,.apk"} /></label>}
    {kind === "media" ? <label>替代文字<input name="alt" required maxLength={200} /></label> : <>
      <label>版本 ID<input name="releaseId" required /></label>
      <label>平台<select name="platform"><option value="windows">Windows</option><option value="android">Android</option></select></label>
      <label>架構<select name="architecture">{["x64", "arm64", "x86", "universal"].map((item) => <option key={item}>{item}</option>)}</select></label>
    </>}
    <button className="admin-primary" disabled={pending}>上傳檔案</button>
    <p role="status">{status}</p>
  </form>;
}
