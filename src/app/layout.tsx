import type { Metadata } from "next";
import { getAssistantIntegration } from "@/core/assistant";
import Shell from "@/components/shell";
import "./globals.css";
import "@/components/catalog.css";

export const metadata: Metadata = {
  title: { default: "KUHUB — 科技生態系平台", template: "%s · KUHUB" },
  description: "探索 KUHUB 的產品、公開專案、實驗室與開發動態。",
};

const themeBootstrap = "try{var t=localStorage.getItem('kuhub-theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t}catch{}";

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-Hant" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeBootstrap }} /></head>
      <body>
        <Shell assistant={getAssistantIntegration()}>{children}</Shell>
      </body>
    </html>
  );
}
