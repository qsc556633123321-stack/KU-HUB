"use client";

/* eslint-disable @next/next/no-img-element -- Inline QR and avatar are private data URLs. */
import {
  minPassword,
  maxPassword,
  passwordIssue,
} from "@/identity/password-policy";
import Benefits from "./benefits";
import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

const account: Record<string, string> = {
  overview: "帳號總覽",
  profile: "個人資料",
  security: "安全中心",
  sessions: "登入工作階段",
  products: "我的產品",
  subscriptions: "訂閱方案",
  licenses: "我的授權",
  devices: "裝置管理",
  beta: "封測中心",
  downloads: "產品下載",
  redeem: "兌換序號",
  notifications: "通知中心",
  connections: "已連結產品",
  "authorized-apps": "已授權應用程式",
  activity: "安全活動",
  privacy: "隱私與帳號管理",
};
const guest: Record<string, string> = {
  login: "登入",
  register: "建立 KU ID",
  verify: "驗證 Email",
  forgot: "忘記密碼",
  resend: "重寄驗證信",
  reset: "重設密碼",
};
const dates = (d: string) =>
  d
    ? new Date(d).toLocaleString("zh-TW", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "尚無紀錄";
const device = (agent: string) =>
  [
    agent.match(/Edg|Firefox|Chrome|Safari/i)?.[0]?.replace("Edg", "Edge"),
    agent.match(/Android|iPhone|iPad|Windows|Mac OS|Linux/i)?.[0],
  ]
    .filter(Boolean)
    .join(" · ") || "其他裝置";
type Member = {
  user: {
    username: string;
    email: string;
    displayName: string;
    avatar: string;
    language: string;
    timezone: string;
    createdAt: string;
    lastLoginAt: string;
    status: string;
    verifiedAt: string;
    mfa: boolean;
  };
  sessions: {
    id: string;
    current: boolean;
    createdAt: string;
    lastUsedAt: string;
    agent: string;
  }[];
  events: { action: string; createdAt: string }[];
};
type Product = {
  id: string;
  product: string;
  local_id: string;
  created_at: string;
  last_used_at: string;
};
type Connections = {
  links: Product[];
  pending: Product[];
  grants: {
    id: string;
    name: string;
    scope: string | string[];
    created_at: string;
  }[];
};
type Result = {
  ok: boolean;
  qr?: string;
  codes?: string[];
  mfaRequired?: boolean;
  firstLogin?: boolean;
};

function Mark() {
  return (
    <Link
      className="kid-brand"
      href="/"
      aria-label="KU ID · 返回 KUHUB 首頁"
      title="返回 KUHUB 首頁"
    >
      <svg
        aria-hidden="true"
        width="36"
        height="36"
        viewBox="0 0 36 36"
        fill="none"
      >
        <rect width="36" height="36" rx="11" fill="var(--accent-bg)" />
        <path
          d="M10 9v18m0-9 9-9m-9 9 9 9m6-11v11"
          stroke="var(--accent-ink)"
          strokeWidth="3.2"
        />
        <circle cx="25" cy="10" r="2" fill="var(--accent-ink)" />
      </svg>{" "}
      KU ID
    </Link>
  );
}
function Orbit() {
  return (
    <svg className="kid-orbit" viewBox="0 0 380 300" aria-hidden="true">
      <defs>
        <linearGradient id="ki-orbit" x2="1" y2=".7">
          <stop stopColor="#9de6ed" />
          <stop offset=".55" stopColor="#ad9bff" />
          <stop offset="1" stopColor="#7063e3" stopOpacity=".25" />
        </linearGradient>
      </defs>
      <g transform="translate(190 150)" fill="none" stroke="url(#ki-orbit)">
        {Array.from({ length: 22 }, (_, n) => (
          <ellipse
            key={n}
            rx={158 - n * 2}
            ry={67 + n * 1.4}
            transform={`rotate(${n * 5 - 46})`}
            opacity={0.25 + n / 32}
          />
        ))}
        <circle r="56" fill="#27264f" strokeWidth="2" />
        <path
          d="M-28 22C-28-11-21-30 2-30S33-9 25 23M-17 28C-17 2-14-19 2-19S20-1 13 30M-6 30C-6 7-5-8 2-8S5 19 3 26"
          stroke="#d4e7ff"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle r="6" fill="#ace8ff" cx="110" cy="-111" />
        <circle r="4" fill="#e5dbff" cx="-135" cy="45" />
      </g>
    </svg>
  );
}

function Password({
  name = "password",
  label = "密碼",
  fresh = false,
  hint,
}: {
  name?: string;
  label?: string;
  fresh?: boolean;
  hint?: string;
}) {
  const id = useId();
  const [shown, set] = useState(false);
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <div className="kid-password">
        <input
          className="input"
          id={id}
          name={name}
          required
          type={shown ? "text" : "password"}
          aria-describedby={hint}
          minLength={fresh ? minPassword : 1}
          maxLength={maxPassword}
          autoComplete={fresh ? "new-password" : "current-password"}
        />
        <button
          type="button"
          aria-controls={id}
          onClick={() => set(!shown)}
          aria-label={(shown ? "隱藏" : "顯示") + label}
        >
          {shown ? "隱藏" : "顯示"}
        </button>
      </div>
    </div>
  );
}
function NewPassword({ register = false }) {
  const group = useRef<HTMLDivElement>(null);
  const hint = useId();
  const [feedback, setFeedback] = useState({
    issue: "",
    mismatch: false,
    ready: false,
    generated: false,
  });

  useEffect(() => {
    const fields = group.current!;
    const form = fields.closest("form");
    function clear() {
      fields
        .querySelectorAll("input")
        .forEach((input) => input.setCustomValidity(""));
      setFeedback({
        issue: "",
        mismatch: false,
        ready: false,
        generated: false,
      });
    }
    form?.addEventListener("reset", clear);
    return () => form?.removeEventListener("reset", clear);
  }, []);

  function update(generated = false) {
    const [pw, confirm] = group.current!.querySelectorAll("input");
    const issue = pw.value ? passwordIssue(pw.value) : "";
    const mismatch = !!confirm.value && confirm.value !== pw.value;
    pw.setCustomValidity(issue);
    confirm.setCustomValidity(mismatch ? "兩次輸入的密碼不一致" : "");
    setFeedback({ issue, mismatch, ready: !!pw.value && !issue, generated });
  }

  function generate() {
    const [pw, confirm] = group.current!.querySelectorAll("input");
    if (
      (pw.value || confirm.value) &&
      !window.confirm("要用隨機密碼取代已輸入的內容嗎？")
    )
      return;
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    pw.value = confirm.value = Array.from(bytes, (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    update(true);
    pw.focus();
  }

  return (
    <div className="kid-new-password" ref={group} onInput={() => update()}>
      <Password
        name={register ? "password" : "newPassword"}
        label={register ? "密碼" : "新密碼"}
        hint={hint}
        fresh
      />
      <div className="kid-advice">
        <small id={hint}>
          {minPassword}–{maxPassword} 個字元。可以用中文短句，空格也算。
        </small>
        <button type="button" onClick={generate}>
          產生隨機密碼
        </button>
      </div>
      <small role="status" className="kid-check" data-ready={feedback.ready}>
        {feedback.generated
          ? "已填入兩欄，請先用密碼管理器保存，再送出。"
          : feedback.issue || (feedback.ready ? "符合密碼規則" : "")}
      </small>
      <Password name="confirm" label="確認密碼" hint={hint + "-match"} fresh />
      <small id={hint + "-match"} className="kid-check" role="status">
        {feedback.mismatch ? "兩次輸入的密碼不一致" : ""}
      </small>
    </div>
  );
}
const username = (value = "") => (
  <label>
    KU ID 使用者名稱
    <input
      className="input"
      name="username"
      defaultValue={value}
      required
      pattern="[A-Za-z0-9_\-]{3,30}"
      autoComplete="username"
    />
    <small>3–30 個英文字母、數字、底線或連字號</small>
  </label>
);
const displayName = (value = "") => (
  <label>
    顯示名稱
    <input
      className="input"
      name="displayName"
      required
      maxLength={60}
      defaultValue={value}
      autoComplete="nickname"
    />
  </label>
);
const email = (
  <label>
    Email
    <input
      className="input"
      name="email"
      type="email"
      maxLength={254}
      autoComplete="email"
      required
    />
  </label>
);
const otp = (
  <label>
    驗證碼或一次性復原碼
    <input
      className="input"
      name="code"
      required
      autoComplete="one-time-code"
      maxLength={64}
    />
  </label>
);

async function call<T>(
  endpoint: string,
  input?: Record<string, unknown>,
): Promise<T> {
  const r = await fetch(endpoint, {
    cache: "no-store",
    ...(input
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        }
      : {}),
  });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data)
    throw new Error(data?.error || "目前無法連線，請再試一次。");
  return data;
}

export default function Center({
  path,
  returnTo,
}: {
  path: string;
  returnTo: string;
}) {
  const [data, setData] = useState<Member>();
  const [apps, setApps] = useState<Connections>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState("");
  const [qr, setQr] = useState("");
  const [codes, setCodes] = useState<string[]>();
  const [second, setSecond] = useState(false);
  const [reload, refresh] = useState(0);
  const [finished, finish] = useState(false);
  const auth = Object.hasOwn(guest, path);
  const login = "/account/login?returnTo=" + encodeURIComponent(returnTo);
  useEffect(() => {
    if (auth) return;
    let alive = true;
    const next = encodeURIComponent(location.pathname + location.search);
    call<Member>("/api/member")
      .then((x) => {
        if (!alive) return;
        setData(x);
        if (
          [
            "welcome",
            "overview",
            "connections",
            "authorized-apps",
            "privacy",
          ].includes(path) &&
          x.user.status === "active"
        )
          return call<Connections>("/api/connections")
            .then((a) => {
              if (alive) setApps(a);
            })
            .catch(() => {
              if (alive) setError("無法載入已連結的服務，請重試。");
            });
      })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof Error && e.message === "請重新登入。")
          location.replace("/account/login?returnTo=" + next);
        else setError("暫時無法載入帳號，請重試。");
      });
    return () => {
      alive = false;
    };
  }, [path, auth, reload]);
  const u = data?.user;

  async function send(ev: FormEvent<HTMLFormElement>, action: string, id = "") {
    ev.preventDefault();
    if (pending) return;
    const form = ev.currentTarget;
    const input: Record<string, unknown> = Object.fromEntries(
      new FormData(form),
    );
    setError("");
    setNotice("");
    setPending(action + id);
    try {
      if (id) input.id = id;
      for (const name of ["remember", "terms", "privacy"])
        if (form.elements.namedItem(name)) input[name] = Boolean(input[name]);
      if (["verify", "reset"].includes(action)) {
        input.token = new URLSearchParams(location.hash.slice(1)).get("token");
        if (!input.token) throw Error("請從信件開啟完整的連結。");
      }
      if (action === "profile") {
        input.avatar = input.remove ? "" : u?.avatar || "";
        const file = input.file;
        if (file instanceof File && file.size) {
          if (
            file.size > 512 * 1024 ||
            !["image/png", "image/jpeg", "image/webp"].includes(file.type)
          )
            throw Error("請使用 512 KB 以內的 PNG、JPEG 或 WebP 圖片。");
          input.avatar = await new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(fr.result);
            fr.onerror = () => reject(Error("無法讀取圖片"));
            fr.readAsDataURL(file);
          });
        }
        delete input.remove;
        delete input.file;
      }
      if (action === "export") {
        const url = URL.createObjectURL(
          new Blob(
            [JSON.stringify({ account: data, connections: apps }, null, 2)],
            { type: "application/json" },
          ),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = "ku-id.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
        return;
      }
      const connection = [
        "unlink",
        "confirm",
        "cancelLink",
        "revokeApp",
      ].includes(action);
      const res = await call<Result>(
        connection ? "/api/connections" : "/api/member?action=" + action,
        connection
          ? {
              ...input,
              action:
                action === "cancelLink"
                  ? "cancel"
                  : action === "revokeApp"
                    ? "revoke"
                    : action,
            }
          : input,
      );
      if (res.mfaRequired) {
        setSecond(true);
        return;
      }
      if (action !== "profile") form.reset();
      if (action === "login") {
        location.replace(
          res.firstLogin && returnTo === "/account"
            ? "/account/welcome"
            : returnTo,
        );
        return;
      }
      if (
        ["logout", "logoutAll", "password", "disable", "deactivate"].includes(
          action,
        )
      ) {
        location.replace("/account/login");
        return;
      }
      if (res.qr) setQr(res.qr);
      if (res.codes) {
        setQr("");
        setCodes(res.codes);
        return;
      }
      if (auth) {
        finish(true);
        window.history.replaceState(null, "", location.pathname);
      } else refresh((v) => v + 1);
      setNotice(
        (
          {
            register: "請查看信箱並開啟驗證連結。若已註冊，可直接登入。",
            verify: "Email 已驗證，請登入 KU ID。",
            forgot: "若帳號符合條件，我們會寄出密碼重設信。",
            reset: "密碼已重設，請重新登入。",
            resend: "若帳號尚未驗證，我們會寄出新連結。",
            email: "請前往新信箱完成驗證。",
            revokeApp: "此應用程式的授權已撤銷。產品本機登入可能仍有效。",
            setup: "請用驗證器掃描下方 QR Code。",
          } as Record<string, string>
        )[action] || "變更已儲存。",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失敗，請重試。");
    } finally {
      setPending("");
      window.scrollTo(0, 0);
    }
  }
  function form(
    action: string,
    title: string,
    fields?: ReactNode,
    id = "",
    warn = false,
  ) {
    return (
      <form
        method="post"
        className="kid-form"
        onSubmit={(ev) => send(ev, action, id)}
      >
        {fields}
        <button
          className={warn ? "button kid-warn" : "button button-primary"}
          disabled={!!pending}
        >
          {pending === action + id ? "處理中…" : title}
        </button>
      </form>
    );
  }
  const feedback = (
    <>
      {error && (
        <p className="kid-error" role="alert">
          {error}{" "}
          <button
            className="button"
            onClick={() => {
              setError("");
              refresh((v) => v + 1);
            }}
          >
            重試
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
  if (auth)
    return (
      <main className="kid kid-gate">
        <aside>
          <Mark />
          <Orbit />
          <h2>
            一個身分，
            <br />
            連結你的 KUHUB。
          </h2>
          <p>管理個人資料、登入安全與產品授權。</p>
        </aside>
        <section>
          <h1>{second ? "雙重驗證" : guest[path]}</h1>
          {feedback}
          {!finished &&
            path === "login" &&
            form(
              path,
              second ? "驗證並登入" : "登入",
              <>
                <div hidden={second} className="kid-form">
                  <label>
                    Email 或 KU ID
                    <input
                      className="input"
                      name="identifier"
                      autoComplete="username"
                      required
                      maxLength={254}
                    />
                  </label>
                  <Password />
                  <div className="kid-row">
                    <label>
                      <input type="checkbox" name="remember" /> 記住我
                    </label>
                    <Link href="/account/forgot">忘記密碼？</Link>
                  </div>
                </div>
                {second && (
                  <>
                    {otp}
                    <button
                      type="button"
                      className="button"
                      onClick={() => setSecond(false)}
                    >
                      返回密碼登入
                    </button>
                  </>
                )}
              </>,
            )}
          {!finished &&
            path === "register" &&
            form(
              path,
              guest[path],
              <>
                {email}
                {username()}
                {displayName()}
                <NewPassword register />
                <details>
                  <summary>閱讀使用條款與隱私政策</summary>
                  <p>
                    請妥善保管密碼，不得冒用他人身分或濫用服務。KU ID
                    保存帳號資料、登入活動與授權紀錄，用於身分驗證、安全通知及提供你選擇的服務。你可隨時在帳號中心撤銷應用程式授權並申請刪除帳號。
                  </p>
                </details>
                <label>
                  <input type="checkbox" required name="terms" /> 同意使用條款
                </label>
                <label>
                  <input type="checkbox" required name="privacy" /> 同意隱私政策
                </label>
              </>,
            )}
          {!finished &&
            path === "verify" &&
            form(
              path,
              guest[path],
              <p>確認這是你申請的帳號或 Email 變更，再繼續驗證。</p>,
            )}
          {!finished &&
            path === "reset" &&
            form(path, guest[path], <NewPassword register />)}
          {!finished &&
            ["forgot", "resend"].includes(path) &&
            form(path, "寄送連結", email)}
          <div className="kid-row">
            {path === "login" ? (
              <Link href="/account/register">建立 KU ID</Link>
            ) : (
              <Link href={login}>返回登入</Link>
            )}
            {["verify", "register", "login"].includes(path) && (
              <Link href="/account/resend">重寄驗證信</Link>
            )}
            {path === "reset" && <Link href="/account/forgot">重新申請</Link>}
          </div>
        </section>
      </main>
    );

  if (!u || !data)
    return (
      <main className="kid" role="status">
        {error ? feedback : "正在載入 KU ID…"}
      </main>
    );
  const recheck = (
    <>
      <Password label="目前密碼" />
      {u.mfa && otp}
    </>
  );
  function confirm(
    action: string,
    label: string,
    description: string,
    id = "",
    fields: ReactNode = recheck,
  ) {
    return (
      <details>
        <summary>{label}</summary>
        <p>{description}</p>
        {form(action, "確認" + label, fields, id, true)}
      </details>
    );
  }
  const historyList = (n?: number) =>
    data.events.length ? (
      data.events.slice(0, n).map((e, i) => (
        <div key={i} className="kid-row">
          <strong>{e.action}</strong>
          <small>{dates(e.createdAt)}</small>
        </div>
      ))
    ) : (
      <p>尚無安全活動。</p>
    );
  const avatar = (
    <div className="kid-face">
      {u.avatar ? <img alt="" src={u.avatar} /> : Array.from(u.displayName)[0]}
    </div>
  );
  const deleting = u.status === "pending_delete";
  const loading = !apps && !error ? <p role="status">正在讀取服務…</p> : null;
  return (
    <main className="kid kid-center">
      <aside>
        <Mark />
        <select
          className="input kid-sections"
          aria-label="切換帳號頁面"
          value={Object.hasOwn(account, path) ? path : "overview"}
          onChange={(event) => {
            const section = event.currentTarget.value;
            if (Object.hasOwn(account, section))
              location.assign(
                section === "overview" ? "/account" : "/account/" + section,
              );
          }}
        >
          {Object.entries(account).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <nav aria-label="KU ID 帳號中心">
          {Object.entries(account).map(([key, title]) => (
            <Link
              key={key}
              href={key === "overview" ? "/account" : "/account/" + key}
              prefetch={false}
              aria-current={path === key ? "page" : undefined}
            >
              {title}
            </Link>
          ))}
        </nav>
        {form("logout", "登出")}
      </aside>
      <article>
        <p className="eyebrow">KU ID　/　ACCOUNT CENTER</p>
        <h1>
          {path === "preferences"
            ? "偏好設定"
            : path === "welcome"
              ? "歡迎使用 KU ID"
              : account[path]}
        </h1>
        {feedback}
        {codes ? (
          <section>
            <h2>儲存一次性復原碼</h2>
            <p>請立即離線保存，每組只能使用一次。離開後無法再次查看。</p>
            <div className="kid-codes">
              {codes.map((c) => (
                <code key={c}>{c}</code>
              ))}
            </div>
            <button
              className="button"
              onClick={() =>
                location.replace(u.mfa ? "/account/security" : "/account/login")
              }
            >
              已安全保存，繼續
            </button>
          </section>
        ) : deleting ? (
          <section>
            <h2>帳號待刪除</h2>
            <p>
              如需繼續使用 KU ID，請在匿名化前取消申請。已撤銷的授權需重新同意。
            </p>
            {form("cancel", "取消刪除申請", recheck)}
          </section>
        ) : (
          <>
            {["overview", "welcome"].includes(path) && (
              <>
                <section className="kid-summary">
                  <div className="kid-person">
                    {avatar}
                    <div>
                      <h2>{u.displayName}</h2>
                      <p>@{u.username}</p>
                    </div>
                  </div>
                  <p>
                    {u.email}　
                    <span>{u.verifiedAt ? "已驗證" : "尚未驗證"}</span>
                  </p>
                  <div className="kid-stats">
                    <Link href="/account/security">
                      雙重驗證<strong>{u.mfa ? "已啟用" : "未啟用"}</strong>
                    </Link>
                    <Link href="/account/sessions">
                      工作階段<strong>{data.sessions.length}</strong>
                    </Link>
                    <Link href="/account/connections">
                      已連結產品<strong>{apps?.links.length ?? "—"}</strong>
                    </Link>
                  </div>
                </section>
                {path === "overview" && <Benefits path={path} />}
                {path === "welcome" && (
                  <section>
                    <h2>開始設定你的帳號</h2>
                    <p>先確認顯示名稱與時區，再前往安全中心綁定驗證器。</p>
                    <Link href="/account/profile">編輯個人資料 →</Link>　
                    <Link href="/account">前往總覽 →</Link>
                  </section>
                )}
                {!u.mfa && (
                  <section>
                    <h2>為登入加上一道保護</h2>
                    <p>即使密碼外洩，也能透過驗證器攔下未經授權的登入。</p>
                    <Link href="/account/security">設定雙重驗證 →</Link>
                  </section>
                )}
                {!!apps?.pending.length && (
                  <Link href="/account/connections">有待確認的產品綁定 →</Link>
                )}
                <section>
                  <div className="kid-row">
                    <h2>最近安全活動</h2>
                    <Link href="/account/activity">全部紀錄</Link>
                  </div>
                  {historyList(3)}
                </section>
              </>
            )}
            {[
              "products",
              "subscriptions",
              "licenses",
              "devices",
              "beta",
              "downloads",
              "redeem",
              "notifications",
            ].includes(path) && <Benefits path={path} />}
            {["profile", "preferences"].includes(path) && (
              <section>
                <div className="kid-person">
                  {avatar}
                  <div>
                    <strong>{u.email}</strong>
                    <p>加入於 {dates(u.createdAt)}</p>
                  </div>
                </div>
                {form(
                  "profile",
                  "儲存變更",
                  <>
                    <label>
                      更新頭像
                      <input
                        className="input"
                        type="file"
                        name="file"
                        accept="image/png,image/jpeg,image/webp"
                      />
                      <small>PNG、JPEG 或 WebP，最多 512 KB。</small>
                    </label>
                    {u.avatar && (
                      <label>
                        <input type="checkbox" name="remove" /> 移除頭像
                      </label>
                    )}
                    {username(u.username)}
                    {displayName(u.displayName)}
                    <label>
                      偏好語言
                      <select
                        className="input"
                        name="language"
                        defaultValue={u.language}
                      >
                        <option value="zh-TW">繁體中文</option>
                        <option value="en">English</option>
                        <option value="ja">日本語</option>
                      </select>
                    </label>
                    <label>
                      時區
                      <input
                        className="input"
                        name="timezone"
                        defaultValue={u.timezone}
                        required
                        list="zones"
                      />
                    </label>
                    <datalist id="zones">
                      {[
                        "Asia/Taipei",
                        "Asia/Tokyo",
                        "UTC",
                        "America/New_York",
                        "Europe/London",
                      ].map((z) => (
                        <option key={z}>{z}</option>
                      ))}
                    </datalist>
                  </>,
                )}
              </section>
            )}
            {path === "security" && (
              <>
                <section>
                  <h2>雙重驗證</h2>
                  {u.mfa ? (
                    <>
                      <p>
                        驗證器已啟用。若遺失裝置，登入時可使用一次性復原碼。
                      </p>
                      {confirm(
                        "regenerate",
                        "重新產生復原碼",
                        "舊復原碼會立即失效。",
                      )}
                      {confirm(
                        "disable",
                        "關閉雙重驗證",
                        "保護將降低，所有裝置需重新登入。",
                      )}
                    </>
                  ) : qr ? (
                    <>
                      <img src={qr} alt="請使用驗證器掃描此 QR Code" />
                      {form(
                        "enable",
                        "啟用雙重驗證",
                        <>
                          <Password label="目前密碼" />
                          <label>
                            驗證器的六位數代碼
                            <input
                              className="input"
                              name="code"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              pattern="[0-9]{6}"
                              required
                            />
                          </label>
                        </>,
                      )}
                    </>
                  ) : (
                    <>
                      <p>輸入密碼取得 QR Code，再使用手機驗證器完成綁定。</p>
                      {form(
                        "setup",
                        "設定驗證器",
                        <Password label="目前密碼" />,
                      )}
                    </>
                  )}
                </section>
                <section>
                  <h2>登入與復原</h2>
                  <p>
                    {u.email} · {u.verifiedAt ? "已驗證" : "待驗證"}
                  </p>
                  {confirm(
                    "password",
                    "修改密碼",
                    "變更後需重新登入。",
                    "",
                    <>
                      {recheck}
                      <NewPassword />
                    </>,
                  )}
                  {confirm(
                    "email",
                    "變更 Email",
                    "完成新信箱驗證後，所有裝置需重新登入。",
                    "",
                    <>
                      {email}
                      {recheck}
                    </>,
                  )}
                  <Link href="/account/forgot">忘記密碼？</Link>
                </section>
                <section>
                  <h2>不認識的登入？</h2>
                  <p>請立即登出其他裝置並變更密碼。</p>
                  <Link href="/account/sessions">檢查登入裝置 →</Link>　
                  <Link href="/account/activity">查看安全活動 →</Link>
                </section>
              </>
            )}
            {path === "sessions" && (
              <section>
                <h2>目前登入的工作階段</h2>
                <p>這裡只管理 KU ID 登入。產品本機登入需由各產品另行登出。</p>
                {data.sessions.map((s) => (
                  <div className="kid-item" key={s.id}>
                    <strong>
                      {device(s.agent)} {s.current && "· 使用中"}
                    </strong>
                    <p>
                      登入於 {dates(s.createdAt)}
                      <br />
                      最近使用 {dates(s.lastUsedAt)}
                    </p>
                    {s.current
                      ? null
                      : confirm(
                          "revoke",
                          "撤銷工作階段",
                          "這個裝置需要重新登入。",
                          s.id,
                          null,
                        )}
                  </div>
                ))}
                {confirm(
                  "others",
                  "登出其他裝置",
                  "僅保留目前的 KU ID 登入。",
                  "",
                  null,
                )}
                {confirm("logoutAll", "全部登出", "包含目前裝置。", "", null)}
              </section>
            )}
            {path === "activity" && (
              <section>
                <h2>近期紀錄</h2>
                {historyList()}
              </section>
            )}
            {path === "connections" && (
              <>
                <section>
                  <h2>等待確認</h2>
                  <p>請先在產品內登入並提出綁定。僅確認由你本人發起的要求。</p>
                  {loading}
                  {apps && !apps.pending.length && (
                    <p>目前沒有待確認的綁定。</p>
                  )}
                  {apps?.pending.map((a) => (
                    <div key={a.id} className="kid-item">
                      <strong>
                        {a.product} · {a.local_id}
                      </strong>
                      {confirm(
                        "confirm",
                        "綁定",
                        "確認產品帳號與 KU ID 均屬於你。",
                        a.id,
                      )}
                      {confirm(
                        "cancelLink",
                        "取消綁定要求",
                        "此要求將失效。",
                        a.id,
                      )}
                    </div>
                  ))}
                </section>
                <section>
                  <h2>產品帳號</h2>
                  {apps && !apps.links.length && <p>尚未連結任何產品。</p>}
                  {apps?.links.map((a) => (
                    <div key={a.id} className="kid-item">
                      <strong>
                        {a.product} · {a.local_id}
                      </strong>
                      <p>
                        已連結於 {dates(a.created_at)}
                        <br />
                        最近使用 {dates(a.last_used_at)}
                      </p>
                      {confirm(
                        "unlink",
                        "解除綁定",
                        "請先確認產品另有登入方式。解除後產品內的既有資料依原服務政策保留。",
                        a.id,
                      )}
                    </div>
                  ))}
                </section>
              </>
            )}
            {path === "authorized-apps" && (
              <section>
                <h2>可存取資料的應用程式</h2>
                {loading}
                {apps && !apps.grants.length && <p>尚未授權任何應用程式。</p>}
                {apps?.grants.map((a) => (
                  <div key={a.id} className="kid-item">
                    <strong>{a.name}</strong>
                    <p>
                      範圍{" "}
                      {Array.isArray(a.scope) ? a.scope.join("、") : a.scope}
                      <br />
                      授權於 {dates(a.created_at)}
                    </p>
                    {confirm(
                      "revokeApp",
                      "撤銷授權",
                      "應用程式將失去此授權，產品端已保存的資料及登入不會自動移除。",
                      a.id,
                    )}
                  </div>
                ))}
              </section>
            )}
            {path === "privacy" && (
              <>
                <section>
                  <h2>資料與同意</h2>
                  <p>
                    KU ID
                    保存個人資料、登入紀錄與產品授權，用於身分驗證及保護帳號。匯出檔案包含目前畫面可讀的資料，請妥善保管。
                  </p>
                  <Link href="/account/authorized-apps">
                    管理或撤銷應用程式授權 →
                  </Link>
                  {apps && form("export", "下載個人資料（JSON）")}
                </section>
                <section>
                  <h2>停用或刪除</h2>
                  <p>
                    這些操作會影響你透過 KU ID
                    使用的服務。產品端的業務紀錄不會連帶刪除。
                  </p>
                  {confirm(
                    "deactivate",
                    "停用帳號",
                    "停用後無法登入，恢復需聯絡管理員。",
                  )}
                  {confirm(
                    "delete",
                    "申請刪除",
                    "申請後授權將失效。可在 30 天內登入取消，匿名化後無法恢復。",
                  )}
                </section>
              </>
            )}
          </>
        )}
      </article>
    </main>
  );
}
