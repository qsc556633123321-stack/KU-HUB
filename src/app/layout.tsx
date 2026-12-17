import type { Metadata } from "next";
import { connection } from "next/server";
import { cache } from "react";
import { getSiteSettings } from "@/platform/content";
import { getAssistantIntegration } from "@/core/assistant";
import Shell from "@/components/shell";
import "./globals.css";
import "@/components/catalog.css";

const site = cache(async () => {
  await connection();
  return getSiteSettings().catch(() => null);
});

export async function generateMetadata(): Promise<Metadata> {
  const settings = await site();
  const name = settings?.name || "KUHUB";
  return { title: {default:`${name} — 科技生態系平台`,template:`%s · ${name}`}, description:settings?.description || "探索 KUHUB 的產品、公開專案、實驗室與開發動態。" };
}

const themeBootstrap = "try{var t=localStorage.getItem('kuhub-theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t}catch{}";

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const settings = await site();
  return (
    <html lang="zh-Hant" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeBootstrap }} /></head>
      <body>
        <Shell assistant={getAssistantIntegration()} brand={settings?.name} contact={settings?.contactUrl} brandMediaId={settings?.brandMediaId}>{children}</Shell>
      </body>
    </html>
  );
}
