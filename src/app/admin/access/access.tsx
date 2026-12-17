"use client";
import Link from "next/link";
import { useCallback, useState, useEffect, type FormEvent } from "react";

type RecordRow = Record<string, string | number | boolean | string[] | null>;
type List = Record<string, RecordRow[]>;
const labels = {
  product: "產品",
  feature: "功能政策",
  plan: "方案版本",
  grant: "授予使用權",
  subscription: "訂閱異動",
  issue: "發行序號",
  license: "序號狀態",
  program: "封測計畫",
  review: "資格審核",
  revoke: "裝置管理",
  reset: "重置名額",
  release: "下載權限",
  explain: "判定原因",
  audit: "操作歷史",
};
type Action = keyof typeof labels;
type Options = [string, string][];
type Field = [string, string, (string | Options)?, boolean?, string?];
const choices = (s: string): Options =>
  s.split(" ").map((t) => {
    const [v, l] = t.split("/");
    return [v, l || v];
  });
const asText = (v: unknown) => (v == null ? "" : String(v));
function time(s: unknown) {
  return s ? new Date(String(s)).toLocaleString("zh-TW") : "不限";
}
function local(s: unknown) {
  if (!s) return "";
  const d = new Date(String(s));
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
const dates: Field[] = [
  ["starts", "開始時間", "datetime-local"],
  ["ends", "結束時間", "datetime-local"],
];
const platforms: Field = ["platforms", "平台代號（逗號分隔）", "array"];
const title: Field = ["name", "顯示名稱", "text", true];
const key: Field = ["key", "識別代號", "text", true];
const tables: Record<Action, string> = {
  product: "products",
  feature: "features",
  plan: "plans",
  grant: "subscriptions",
  subscription: "subscriptions",
  issue: "licenses",
  license: "licenses",
  program: "programs",
  review: "applications",
  revoke: "devices",
  reset: "devices",
  release: "releases",
  explain: "features",
  audit: "audits",
};
const hints: Partial<Record<Action, string>> = {
  feature:
    "同產品、同代號會覆寫原政策。新功能預設關閉。多選清單可按 Ctrl 或 Command 加選。",
  plan: "儲存一律新增版本，既有訂閱保留舊版權益。價格為設定值，沒有扣款。",
  grant: "請先選擇會員，方案、功能或群組限填一項。",
  subscription: "僅手動授予的訂閱可更改方案與期限，留空保留原值。",
  issue: "邀請碼僅選封測計畫，其他類型僅選方案。完整代碼只在此顯示一次。",
  release: "私人版本須選擇所需功能或封測資格。",
  reset: "撤銷選定會員在此產品的所有裝置。",
  explain: "以指定會員及 Client 檢查政策。模擬結果不會授權。",
  review: "可一次選取多名申請者。",
};
export default function Access({
  csrf,
  initialMember,
  fresh,
}: {
  csrf: string;
  initialMember: string;
  fresh: boolean;
}) {
  const [list, setList] = useState<List>({}),
    [member, chooseMember] = useState(initialMember),
    [product, chooseProduct] = useState(""),
    [tab, choose] = useState<Action>(initialMember ? "grant" : "product"),
    [edit, select] = useState<RecordRow>({}),
    [pending, wait] = useState(false),
    [error, fail] = useState(""),
    [receipt, report] = useState(""),
    [codes, show] = useState<string[]>([]);
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/access", { cache: "no-store" });
      const r = await response.json();
      if (!response.ok) throw Error(r.error || "讀取失敗");
      setList(r.data);
      chooseProduct((p) => p || r.data.products[0]?.id || "");
    } catch {
      fail("讀取失敗，請重新登入或稍後重試。");
    }
  }, []);
  useEffect(() => {
    const task = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(task);
  }, [load]);
  function clear() {
    select({});
    report("");
    fail("");
    show([]);
  }
  function change(a: Action) {
    clear();
    choose(a);
  }
  function rows(table: string) {
    return (list[table] || []).filter(
      (r) =>
        table === "products" ||
        table === "members" ||
        (table === "releases" ? r.project_id === product : !r.product) ||
        r.product === product,
    );
  }
  function username(id: unknown) {
    return asText(list.members?.find((m) => m.id === id)?.username || id);
  }
  function summary(r: RecordRow) {
    return [
      r.name ||
        r.username ||
        r.mask ||
        r.action ||
        r.feature ||
        r.group_key ||
        r.project_id ||
        r.id,
      r.member_id && username(r.member_id),
      r.key,
      r.version && "v" + r.version,
      r.status,
      r.channel,
      r.mode,
      r.emergency && "緊急停用",
      r.enabled === false && "已停用",
      r.program && rows("programs").find((p) => p.id === r.program)?.name,
      r.reason,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  const options = (table: string, id = "id"): Options =>
    rows(table).map((r) => [String(r[id]), summary(r)]);
  const plan: Field = ["plan", "方案版本", options("plans")];
  const program: Field = ["program", "封測計畫", options("programs")];
  const feature: Field = ["feature", "指定功能", options("features", "key")];
  const state = choices("active/啟用 suspended/暫停 revoked/撤銷");
  const fields: Record<Action, Field[]> = {
    product: [title, ["enabled", "啟用產品", "checkbox"]],
    feature: [
      key,
      title,
      ["description", "說明"],
      ["category", "分類"],
      ["development", "研發", choices("building/研發中 ready/完成")],
      ["testing", "測試", choices("pending/待驗證 passed/通過")],
      ["deployment", "部署", choices("offline/未部署 live/已部署")],
      ["publication", "發布", choices("private/未公開 public/已公開")],
      [
        "mode",
        "授權政策",
        choices(
          "off/關閉 developer/開發者 internal/內部測試 members/指定會員 beta/封測 plan/方案 public/全體",
        ),
      ],
      ["members", "指定會員", options("members")],
      ["devices", "指定裝置", options("devices")],
      ["groups", "群組代號（逗號分隔）", "array"],
      platforms,
      ["environment", "環境", choices("production staging development")],
      ["minVersion", "最低版本"],
      program,
      ["rollout", "灰度比例 (%)", "number", false, "100"],
      ["emergency", "緊急停用", "checkbox"],
      ["upgrade", "展示升級提示", "checkbox"],
      ...dates,
    ],
    plan: [
      key,
      title,
      ["features", "功能清單", options("features", "key")],
      [
        "period",
        "週期",
        choices("monthly/每月 yearly/每年 lifetime/永久 custom/自訂"),
      ],
      ["price", "價格", "number"],
      ["currency", "貨幣代碼"],
      ["deviceLimit", "裝置上限", "number"],
      ["quota", "額度", "number"],
      ["trialDays", "試用天數", "number"],
      ["public", "公開方案", "checkbox"],
      ["available", "開放新增訂閱", "checkbox"],
    ],
    grant: [plan, feature, ["group", "群組代號"], ...dates],
    subscription: [
      ["id", "訂閱", options("subscriptions"), true],
      ["status", "狀態", [...state, ["cancelled", "取消"]]],
      plan,
      dates[1],
    ],
    issue: [
      [
        "kind",
        "序號類型",
        choices(
          "single/單次 gift/贈送 limited/限期 lifetime/永久 test/測試 internal/內部 enterprise/企業 invite/邀請",
        ),
      ],
      plan,
      program,
      ["member", "指定兌換人", options("members")],
      ["count", "批次數量", "number", false, "1"],
      ["uses", "每碼可用次數", "number", false, "1"],
      ["days", "啟用後有效天數", "number"],
      ...dates,
    ],
    license: [
      ["id", "序號", options("licenses"), true],
      ["status", "狀態", state],
    ],
    program: [
      ["id", "修改計畫（留空新增）", options("programs")],
      title,
      [
        "status",
        "階段",
        choices(
          "draft/草稿 recruiting/招募 active/測試中 closed/已關閉 archived/封存",
        ),
      ],
      platforms,
      ["channel", "通道", choices("beta alpha internal development")],
      ["capacity", "名額", "number", true],
      ["public", "公開招募", "checkbox"],
      ...dates,
    ],
    review: [
      ["ids", "申請者", options("applications"), true],
      [
        "status",
        "審核結果",
        choices("approved/核准 waitlisted/候補 revoked/撤銷"),
      ],
    ],
    revoke: [["id", "撤銷裝置", options("devices"), true]],
    reset: [],
    release: [
      ["id", "版本", options("releases"), true],
      feature,
      program,
      ["private", "私人下載", "checkbox", false, "true"],
    ],
    explain: [
      ["key", "功能", options("features", "key"), true],
      ["client", "Client ID", options("clients"), true],
      ["version", "版本"],
      ["device", "裝置", options("devices")],
    ],
    audit: [],
  };
  const scope = ["grant", "reset", "explain"].includes(tab);
  function control([
    name,
    label,
    type = "text",
    required = false,
    initial = "",
  ]: Field) {
    const value =
      edit[name.replace(/[A-Z]/g, (v) => "_" + v.toLowerCase())] ?? initial;
    const multi = ["members", "devices", "features", "ids"].includes(name);
    const empty =
      [
        "id",
        "client",
        "member",
        "plan",
        "program",
        "feature",
        "device",
        "environment",
        "key",
      ].includes(name) || multi;
    return (
      <label key={name}>
        {label}
        {required ? " *" : ""}
        {Array.isArray(type) ? (
          <select
            name={name}
            defaultValue={
              multi
                ? Array.isArray(value)
                  ? value
                  : []
                : String(value || (!empty && type[0]?.[0]) || "")
            }
            required={required}
            multiple={multi}
          >
            {!multi && empty && <option value="">請選擇</option>}
            {type.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        ) : type === "checkbox" ? (
          <input type="checkbox" name={name} defaultChecked={!!value} />
        ) : (
          <input
            type={type === "array" ? "text" : type}
            name={name}
            defaultValue={
              type === "datetime-local" ? local(value) : String(value)
            }
            required={required}
            step={name === "price" ? "0.01" : undefined}
            min={type === "number" ? 0 : undefined}
          />
        )}
      </label>
    );
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      fd = new FormData(form);
    const data: Record<string, unknown> = {
      product: tab === "product" ? fd.get("product") : product,
    };
    if (scope) data.member = member;
    for (const [name, , type] of fields[tab]) {
      const v = String(fd.get(name) || "").trim();
      if (type === "checkbox") data[name] = fd.has(name);
      else if (["members", "devices", "features", "ids"].includes(name))
        data[name] = fd.getAll(name);
      else if (v)
        data[name] =
          type === "array"
            ? v
                .split(",")
                .map((k) => k.trim())
                .filter(Boolean)
            : type === "datetime-local"
              ? new Date(v).toISOString()
              : v;
    }
    wait(true);
    report("");
    fail("");
    show([]);
    try {
      const response = await fetch("/api/admin/access", {
        method: "POST",
        headers: { "X-CSRF-Token": csrf, "Content-Type": "application/json" },
        body: JSON.stringify({
          action: tab,
          data,
          password: fd.get("password"),
          reason: fd.get("reason"),
          confirm: fd.has("confirm"),
        }),
      });
      const r = await response.json();
      if (!response.ok) {
        fail(String(r.error || "操作失敗，請確認權限與輸入。"));
        return;
      }
      if (tab === "product") chooseProduct(String(data.product));
      if (r.data?.codes) show(r.data.codes);
      report(
        tab === "explain"
          ? (r.data.allowed ? "允許" : "拒絕") + " · " + r.data.reason
          : "操作完成",
      );
      form.reset();
      select({});
      await load();
    } catch {
      fail("無法確認操作結果。請先重新整理並查核操作歷史。");
    } finally {
      wait(false);
    }
  }
  return (
    <main className="grant-panel identity-admin">
      <p className="eyebrow">KU ID / PRODUCT ACCESS</p>
      <h1>產品使用權</h1>
      <div className="deck admin-panel">
        <label>
          目前產品
          <select
            value={product}
            disabled={pending}
            onChange={(e) => {
              clear();
              chooseProduct(e.target.value);
            }}
          >
            <option value="">請選擇</option>
            {options("products").map(([id, n]) => (
              <option key={id} value={id}>
                {n} · {id}
              </option>
            ))}
          </select>
        </label>
        <label>
          會員篩選與授予對象
          <select
            value={member}
            disabled={pending}
            onChange={(e) => {
              clear();
              chooseMember(e.target.value);
            }}
          >
            <option value="">全部會員</option>
            {options("members").map(([id, n]) => (
              <option key={id} value={id}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      {member && (
        <section className="admin-panel">
          <h2>@{username(member)}</h2>
          <Link href={"/admin/users?edit=" + encodeURIComponent(member)}>
            會員詳細資料、綁定與安全活動 →
          </Link>
          {(["subscription", "license", "revoke", "review"] as Action[]).map(
            (a) => (
              <details key={a} open>
                <summary>{labels[a]}</summary>
                {rows(tables[a])
                  .filter((r) => r.member_id === member)
                  .map((r) => (
                    <p key={String(r.id)}>
                      {summary(r)} · {time(r.ends)}
                    </p>
                  ))}
              </details>
            ),
          )}
        </section>
      )}
      <nav aria-label="管理項目" className="tabs">
        {Object.entries(labels).map(([a, l]) => (
          <button
            type="button"
            disabled={pending}
            aria-pressed={a === tab}
            key={a}
            onClick={() => change(a as Action)}
          >
            {l}
          </button>
        ))}
      </nav>
      {!fresh && <p role="alert">請重新登入完成雙重驗證後再操作。</p>}
      {tab !== "audit" && (
        <section className="admin-panel">
          <h2>{labels[tab]}</h2>
          <p className="muted">{hints[tab]}</p>
          <form
            className="admin-form"
            key={JSON.stringify([tab, member, product, edit.id])}
            onSubmit={submit}
          >
            <fieldset disabled={!fresh || pending}>
              <div className="deck">
                {tab === "product" && (
                  <label>
                    產品代號 *
                    <input
                      name="product"
                      defaultValue={asText(edit.id)}
                      required
                    />
                  </label>
                )}
                {fields[tab].map(control)}
              </div>
              {scope && !member && <p>請先於上方選擇會員。</p>}
              <label>
                操作原因
                <input name="reason" minLength={3} maxLength={180} required />
              </label>
              <label>
                管理員密碼
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <label>
                <span>
                  <input name="confirm" required type="checkbox" /> 確認
                  {labels[tab]}與操作對象
                </span>
              </label>
              <button
                disabled={(!product && tab !== "product") || (scope && !member)}
                className="admin-primary"
              >
                {pending ? "提交中…" : "確認送出"}
              </button>
            </fieldset>
          </form>
        </section>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button
            onClick={() => {
              fail("");
              void load();
            }}
          >
            重新整理
          </button>
        </p>
      )}
      <p className="receipt" role="status">
        {receipt}
      </p>
      {!!codes.length && (
        <div className="admin-panel">
          請立即安全保存，離開後無法再次取得。
          {codes.map((c) => (
            <p key={c}>
              <code>{c}</code>
            </p>
          ))}
          <button onClick={() => show([])}>已保存並清除</button>
        </div>
      )}
      <section className="admin-panel records">
        <h2>現有紀錄</h2>
        {!list.products && !error
          ? "讀取中…"
          : !rows(tables[tab]).length
            ? "目前沒有紀錄。"
            : rows(tables[tab]).map((r) => (
                <article key={asText(r.id)}>
                  <div>
                    <strong>{summary(r)}</strong>
                    <small>
                      {r.starts && "生效 " + time(r.starts) + " · "}
                      {r.starts && "到期 " + time(r.ends)}
                      {r.created_at && "　建立 " + time(r.created_at)}
                    </small>
                    <details>
                      <summary>詳細資料</summary>
                      <code>{JSON.stringify(r, null, 2)}</code>
                    </details>
                  </div>
                  {["feature", "plan", "program", "product"].includes(tab) && (
                    <button
                      disabled={pending}
                      onClick={() => {
                        clear();
                        select(r);
                        window.scrollTo(0, 0);
                      }}
                    >
                      帶入設定
                    </button>
                  )}
                </article>
              ))}
      </section>
    </main>
  );
}
