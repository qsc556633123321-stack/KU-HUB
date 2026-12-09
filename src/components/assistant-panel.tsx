"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

export type AssistantAvailability = {
  status: string;
  mode: string;
  message: string;
  capabilities: readonly { id: string; label: string; status: string }[];
};

const routeLabels: Readonly<Record<string, string>> = {
  "/": "首頁",
  "/products": "產品目錄",
  "/projects": "專案目錄",
  "/labs": "實驗室",
  "/updates": "開發動態",
  "/status": "服務狀態",
  "/assistant": "KU AI",
};

function getPublicPage(path: string) {
  if (Object.hasOwn(routeLabels, path)) return { label: routeLabels[path], slug: "" };
  const detail = /^\/(products|projects)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(path);
  if (!detail || detail[2].length > 80) return null;
  return { label: detail[1] === "products" ? "產品" : "專案", slug: detail[2] };
}

export default function AssistantPanel({ path, open, onClose, availability }: {
  path: string;
  open: boolean;
  onClose: () => void;
  availability: AssistantAvailability;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const context = getPublicPage(path);

  useEffect(() => {
    const panel = dialog.current;
    if (panel && open && !panel.open) panel.showModal();
    if (panel && !open && panel.open) panel.close();
  }, [open]);

  return (
    <dialog className="assistant-panel" id="ku-ai-panel" ref={dialog} onClose={onClose} aria-labelledby="ku-ai-title">
      <div className="assistant-panel-inner">
        <div className="assistant-panel-head">
          <div className="assistant-panel-brand">
            <span className="assistant-avatar" aria-hidden="true"><span className="assistant-spark" /></span>
            <div>
              <h2 id="ku-ai-title">KU AI</h2>
              <p>助理整合</p>
            </div>
          </div>
          <button className="icon-button close-panel" type="button" onClick={onClose} aria-label="關閉助理">×</button>
        </div>
        {context && (
          <div className="assistant-context">
            <p>目前頁面</p>
            <strong>{context.label}{context.slug && <code>{context.slug}</code>}</strong>
          </div>
        )}
        <div className="assistant-availability">
          <p className="pill state-neutral">尚未連線</p>
          <h3>助理連線準備中</h3>
          <p>{availability.message}</p>
          <p>這個面板只在本機顯示目前的公開頁面類型及識別碼。</p>
        </div>
        <Link href="/assistant" className="button button-primary" onClick={onClose}>查看 KU AI 整合狀態</Link>
      </div>
    </dialog>
  );
}
