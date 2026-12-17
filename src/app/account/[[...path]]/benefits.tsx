"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode, type FormEvent } from "react";

const status: Record<string, string> = {
  active: "有效",
  expired: "已到期",
  scheduled: "尚未生效",
  revoked: "已撤銷",
  trialing: "試用中",
  suspended: "已暫停",
  cancelled: "已終止",
  approved: "已核准",
  pending: "待審核",
  waitlisted: "候補中",
  recruiting: "招募中",
  closed: "已結束",
  archived: "已封存",
  manual: "手動授予",
  license: "授權碼",
  trial: "試用",
  invite: "邀請碼",
  gift: "贈送",
  single: "單次",
  limited: "限期",
  lifetime: "永久",
  internal: "內部",
  test: "測試",
  enterprise: "企業",
};
const label = (v: string) => status[v] || v;
const date = (s: string) =>
  s ? new Date(s).toLocaleDateString("zh-TW") : "無期限";
type Item = {
  id: string;
  name: string;
  product: string;
  starts: string;
  ends: string;
  status: string;
};
type Dashboard = {
  products: Item[];
  plans: (Item & {
    trial_days: number;
    untried: boolean;
    device_limit: number;
    quota: number | null;
  })[];
  licenses: (Item & { mask: string; kind: string; activated_at: string })[];
  subscriptions: (Item & {
    source: string;
    device_limit: number;
    quota: number | null;
  })[];
  devices: (Item & {
    platform: string;
    version: string;
    created_at: string;
    last_used_at: string;
  })[];
  beta: (Item & {
    platforms: string[];
    application: string;
    channel: string;
  })[];
  notifications: { action: string; created_at: string }[];
};
type Download = {
  id: string;
  product: string;
  version: string;
  channel: string;
  platform: string;
  architecture: string;
  fileName: string;
  sha256: string;
  downloadUrl: string;
};
const live = (item: Item) => ["active", "trialing"].includes(item.status);
const inWindow = (item: Item, now: number) =>
  +new Date(item.starts) <= now && (!item.ends || now < +new Date(item.ends));
export default function Benefits({ path }: { path: string }) {
  const [data, load] = useState<Dashboard>(),
    [downloads, files] = useState<Download[]>(),
    [busy, wait] = useState(false),
    [failure, fail] = useState(""),
    [notice, notify] = useState(""),
    [tick, retry] = useState(0),
    [now, stamp] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/me/" + (path === "downloads" ? "downloads" : "center"), {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const body = await r.json();
        if (controller.signal.aborted) return;
        if (path === "downloads") files(body.data);
        else load(body.data);
        stamp(Date.now());
      })
      .catch(() => {
        if (!controller.signal.aborted)
          fail("暫時無法讀取，請重試或重新登入。");
      });
    return () => controller.abort();
  }, [path, tick]);
  function refresh() {
    load(undefined);
    files(undefined);
    fail("");
    retry((i) => i + 1);
  }
  async function mutate(
    e: FormEvent<HTMLFormElement>,
    action: string,
    defaults: Record<string, string>,
  ) {
    e.preventDefault();
    const form = e.currentTarget;
    const input = Object.fromEntries(new FormData(form));
    wait(true);
    fail("");
    notify("");
    try {
      const result = await fetch("/api/v1/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...defaults, ...input }),
      });
      if (!result.ok) {
        fail("未能完成操作。請確認資格、輸入或有效期限，重新整理後再試。");
        return;
      }
      form.reset();
      notify("已完成操作。");
      refresh();
    } catch {
      fail("無法確認操作結果，請重新整理查看。");
    } finally {
      wait(false);
    }
  }
  const form = (
    endpoint: string,
    title: string,
    defaults: Record<string, string>,
    fields?: ReactNode,
  ) => (
    <form className="kid-form" onSubmit={(e) => mutate(e, endpoint, defaults)}>
      {fields}
      <button className="button button-primary" disabled={busy}>
        {busy ? "處理中…" : title}
      </button>
    </form>
  );
  const feedback = (
    <>
      {failure && (
        <p className="kid-error" role="alert">
          {failure}{" "}
          <button className="button" onClick={refresh}>
            重新整理
          </button>
        </p>
      )}
      {notice && (
        <p className="kid-notice" role="status">
          {notice}
        </p>
      )}
    </>
  );
  const product = (id: string) =>
    data?.products.find((p) => p.id === id)?.name || id;
  if (path === "downloads" && downloads)
    return (
      <>
        {feedback}
        <section>
          <h2>可用安裝包</h2>
          <p>下載前會再次確認資格，請核對檔案雜湊。</p>
          {downloads.length === 0 && <p>尚無可用安裝包。</p>}
          {downloads.map((d) => (
            <div className="kid-item" key={d.id}>
              <strong>
                {d.product} · {d.version} · {d.channel}
              </strong>
              <p>
                {d.platform} · {d.architecture}
              </p>
              <details>
                <summary>SHA-256</summary>
                <code>{d.sha256}</code>
              </details>
              {/^\/api\//.test(d.downloadUrl) && (
                <a href={d.downloadUrl} download>
                  下載 {d.fileName} ↓
                </a>
              )}
            </div>
          ))}
        </section>
      </>
    );
  if (!data)
    return failure ? feedback : <p role="status">正在確認產品使用權…</p>;
  const current = data.subscriptions.filter(live);
  const expiring = current.filter(
    (s) => s.ends && +new Date(s.ends) - now <= 7 * 86400000,
  );
  const qualified = data.beta.filter(
    (b) =>
      b.application === "approved" && b.status === "active" && inWindow(b, now),
  );
  const latest = data.notifications[0];
  if (path === "overview")
    return (
      <section>
        <div className="kid-row">
          <h2>我的使用權</h2>
          <Link href="/account/redeem">兌換序號 →</Link>
        </div>
        <div className="kid-benefits">
          {[
            ["products", "產品", data.products.length],
            ["subscriptions", "有效方案", current.length],
            ["licenses", "有效序號", data.licenses.filter(live).length],
            ["devices", "授權裝置", data.devices.filter(live).length],
            ["beta", "可用封測", qualified.length],
          ].map(([route, text, count]) => (
            <Link key={route} href={"/account/" + route}>
              <strong>{count}</strong>
              {text}
            </Link>
          ))}
        </div>
        {expiring.map((s) => (
          <Link key={s.id} href="/account/subscriptions">
            {s.name} 將於 {date(s.ends)} 到期
          </Link>
        ))}
        {latest && (
          <Link href="/account/notifications">
            最新通知 · {latest.action} →
          </Link>
        )}
      </section>
    );
  const empty = (text: string) => <p>{text}</p>;
  return (
    <>
      {feedback}
      {path === "products" && (
        <>
          <section>
            <h2>已連結或持有使用權</h2>
            {!data.products.length && empty("尚未使用任何產品。")}
            {data.products.map((p) => (
              <div className="kid-row" key={p.id}>
                <strong>{p.name}</strong>
                <span>{p.id}</span>
              </div>
            ))}
            <Link href="/account/connections">管理帳號連結 →</Link>
          </section>
          <section>
            <h2>公開方案</h2>
            {!data.plans.length && empty("目前沒有公開方案。")}
            {data.plans.map((p) => (
              <div className="kid-item" key={p.id}>
                <strong>
                  {product(p.product)} · {p.name}
                </strong>
                {p.device_limit > 0 && <p>裝置上限 {p.device_limit}</p>}
                {p.trial_days > 0 &&
                  p.untried &&
                  form(
                    "subscriptions/trial",
                    "開始 " + p.trial_days + " 天試用",
                    { product: p.product, plan: p.id },
                  )}
              </div>
            ))}
          </section>
        </>
      )}
      {path === "redeem" && (
        <section>
          <h2>兌換授權碼或邀請碼</h2>
          <p>請輸入發行者提供的產品代號及完整序號，請勿將序號交給他人。</p>
          {form(
            "licenses/redeem",
            "確認兌換",
            {},
            <>
              <label>
                產品代號
                <input
                  className="input"
                  name="product"
                  required
                  autoComplete="off"
                  maxLength={120}
                />
              </label>
              <label>
                授權碼或邀請碼
                <input
                  className="input"
                  type="password"
                  name="code"
                  autoComplete="off"
                  required
                  maxLength={120}
                />
              </label>
            </>,
          )}
          <Link href="/account/licenses">查看我的授權 →</Link>
        </section>
      )}
      {path === "licenses" && (
        <section>
          <h2>授權紀錄</h2>
          {!data.licenses.length && empty("尚未取得授權碼。")}
          {data.licenses.map((l) => (
            <div key={l.id} className="kid-item">
              <strong>
                {product(l.product)} · {label(l.kind)} · {label(l.status)}
              </strong>
              <p>
                {l.mask}　
                {l.activated_at ? "啟用 " + date(l.activated_at) : "尚未啟用"}
                　到期 {date(l.ends)}
              </p>
            </div>
          ))}
          <Link href="/account/redeem">兌換序號 →</Link>
        </section>
      )}
      {path === "subscriptions" && (
        <section>
          <h2>方案與期限</h2>
          {!data.subscriptions.length && empty("你尚未取得任何方案。")}
          {data.subscriptions.map((s) => (
            <div className="kid-item" key={s.id}>
              <strong>
                {product(s.product)} · {s.name} · {label(s.status)}
              </strong>
              <p>
                {label(s.source)}　{date(s.starts)} — {date(s.ends)}
              </p>
              {s.device_limit > 0 && <p>裝置上限 {s.device_limit}</p>}
              {s.quota != null && <p>方案額度 {s.quota}</p>}
            </div>
          ))}
          <Link href="/account/products">查看公開方案 →</Link>
        </section>
      )}
      {path === "beta" && (
        <section>
          <h2>測試計畫</h2>
          {!data.beta.length && empty("目前沒有適用的測試計畫。")}
          {data.beta.map((b) => (
            <div key={b.id} className="kid-item">
              <strong>
                {b.name} · {label(b.application || b.status)}
              </strong>
              <p>
                {product(b.product)} · {b.channel} ·{" "}
                {b.platforms.join("、") || "不限平台"}
              </p>
              <p>
                {date(b.starts)} — {date(b.ends)}
              </p>
              {!b.application &&
                b.status === "recruiting" &&
                inWindow(b, now) &&
                form("beta/apply", "申請參加", {
                  product: b.product,
                  program: b.id,
                })}
              {qualified.includes(b) && (
                <>
                  <Link href="/account/downloads">下載測試版本 →</Link>
                  {form(
                    "beta/feedback",
                    "提交回饋",
                    { product: b.product, program: b.id },
                    <label>
                      測試回饋
                      <textarea
                        name="text"
                        className="input"
                        maxLength={3000}
                        required
                      />
                    </label>,
                  )}
                </>
              )}
            </div>
          ))}
        </section>
      )}
      {path === "devices" && (
        <section>
          <h2>已授權裝置</h2>
          <p>
            由產品完成裝置驗證。瀏覽器登入紀錄請至{" "}
            <Link href="/account/sessions">登入工作階段</Link>。
          </p>
          {!data.devices.length && empty("尚無授權裝置。")}
          {data.devices.map((d) => (
            <div className="kid-item" key={d.id}>
              <strong>
                {d.name} · {label(d.status)}
              </strong>
              <p>
                {product(d.product)} · {d.platform} · {d.version}
              </p>
              <p>
                首次 {date(d.created_at)}　最近 {date(d.last_used_at)}
              </p>
              {live(d) && (
                <>
                  <details>
                    <summary>重新命名</summary>
                    {form(
                      "devices/rename",
                      "儲存名稱",
                      { product: d.product, id: d.id },
                      <label>
                        裝置名稱
                        <input
                          name="name"
                          className="input"
                          required
                          defaultValue={d.name}
                          maxLength={120}
                        />
                      </label>,
                    )}
                  </details>
                  <details>
                    <summary>解除綁定</summary>
                    {form("devices/revoke", "確認撤銷裝置授權", {
                      product: d.product,
                      id: d.id,
                    })}
                  </details>
                  <details>
                    <summary>遠端登出</summary>
                    <p>
                      同時撤銷此裝置與該產品的授權，其他裝置也需要重新同意。
                    </p>
                    {form("devices/logout", "確認登出", {
                      product: d.product,
                      id: d.id,
                    })}
                  </details>
                </>
              )}
            </div>
          ))}
        </section>
      )}
      {path === "notifications" && (
        <section>
          <h2>最近通知</h2>
          {!data.notifications.length && empty("沒有新通知。")}
          {data.notifications.map((n, i) => (
            <div className="kid-row" key={i}>
              <strong>{n.action}</strong>
              <small>{new Date(n.created_at).toLocaleString("zh-TW")}</small>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
