"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import AssistantPanel, { type AssistantAvailability } from "./assistant-panel";

const navigation = [
  ["/products", "產品"],
  ["/projects", "專案"],
  ["/downloads", "下載"],
  ["/labs", "實驗室"],
  ["/updates", "開發動態"],
  ["/status", "服務狀態"],
  ["/assistant", "KU AI"],
  ["/account", "KU ID"],
] as const;

function currentPage(path: string, href: string) {
  return path === href || path.startsWith(href + "/");
}

function ThemeControl() {
  function toggleTheme() {
    const root = document.documentElement;
    const active = root.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const theme = active === "dark" ? "light" : "dark";
    root.dataset.theme = theme;
    try { localStorage.setItem("kuhub-theme", theme); } catch { /* Store only when available. */ }
  }

  return (
    <button className="icon-button theme-toggle" type="button" onClick={toggleTheme} aria-label="切換亮色與暗色主題" title="切換主題">
      <span className="theme-icon" aria-hidden="true" />
    </button>
  );
}

function BrandMark({id}:{id:string}) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/api/files/${id}`} alt="" width={36} height={36} />;
}

export default function Shell({ children, assistant, brand = "KUHUB", contact, brandMediaId }: Readonly<{ children: ReactNode; assistant: AssistantAvailability; brand?:string; contact?:string; brandMediaId?:string }>) {
  const path = usePathname();
  const [expandedPath, setExpandedPath] = useState<string | null>(null);
  const [openAssistant, setOpenAssistant] = useState(false);
  const expanded = expandedPath === path;
  if (path === "/account" || path.startsWith("/account/") || path === "/admin" || path.startsWith("/admin/")) return children;

  return (
    <>
      <a className="skip-link" href="#main-content">跳至主要內容</a>
      <header className="site-header">
        <div className="container shell-header">
          <Link href="/" className="wordmark" aria-label="KUHUB 首頁">
            {brandMediaId ? <BrandMark id={brandMediaId} /> : <span className="wordmark-icon" aria-hidden="true" />}<span>{brand}</span>
          </Link>
          <nav className="shell-nav" id="main-navigation" aria-label="主要導覽" data-expanded={expanded}>
            {navigation.map(([href, label]) => (
              <Link key={href} href={href} aria-current={currentPage(path, href) ? "page" : undefined}
                onClick={() => setExpandedPath(null)}>{label}</Link>
            ))}
          </nav>
          <div className="shell-actions">
            <ThemeControl />
            <button className="button assistant-trigger" type="button" onClick={() => setOpenAssistant(true)}
              aria-haspopup="dialog" aria-controls="ku-ai-panel">
              <span className="assistant-spark" aria-hidden="true" /> 助理
            </button>
            <button className="icon-button menu-toggle" type="button" aria-controls="main-navigation" aria-expanded={expanded}
              aria-label={expanded ? "關閉主選單" : "開啟主選單"} onClick={() => setExpandedPath(expanded ? null : path)}>
              <span aria-hidden="true" className="menu-icon" />
            </button>
          </div>
        </div>
      </header>

      <div id="main-content" tabIndex={-1}>{children}</div>

      <footer className="site-footer">
        <div className="container footer-wrap">
          <div className="footer-brand" id="about">
            <Link href="/" className="wordmark"><span className="wordmark-icon" aria-hidden="true" /><span>KUHUB</span></Link>
            <p>數位產品、公開工具與技術研究。</p>
          </div>
          <div className="footer-links">
            <Link href="/projects">公開專案</Link>
            <Link href="/status">服務狀態</Link>
            <Link href="/privacy">隱私</Link>
            <a id="contact" href={contact || "https://github.com/qsc556633123321-stack/KU-HUB/issues"}>網站回饋</a>
          </div>
        </div>
      </footer>
      <AssistantPanel path={path} open={openAssistant} onClose={() => setOpenAssistant(false)} availability={assistant} />
    </>
  );
}

