import { notFound } from "next/navigation";
import Center from "./center";
import "./account.css";

export const metadata = {
  title: "KU ID 帳號中心",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export const dynamic = "force-dynamic";

function target(raw: string | string[] | undefined) {
  if (typeof raw === "string") {
    try {
      const url = new URL(raw, "https://ku.invalid");
      if (
        raw.startsWith("/") &&
        url.origin === "https://ku.invalid" &&
        !url.pathname.startsWith("//")
      )
        return url.pathname + url.search;
      if (
        process.env.KU_ISSUER &&
        url.origin === new URL(process.env.KU_ISSUER).origin &&
        /^\/interaction\/[\w-]+$/.test(url.pathname) &&
        !url.username &&
        !url.password
      )
        return url.origin + url.pathname;
    } catch {}
  }
  return "/account";
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const path = (await params).path?.join("/") || "overview";
  if (
    ![
      "overview",
      "login",
      "verify",
      "register",
      "forgot",
      "resend",
      "reset",
      "profile",
      "security",
      "sessions",
      "connections",
      "authorized-apps",
      "activity",
      "privacy",
      "welcome",
      "preferences",
      "products",
      "subscriptions",
      "licenses",
      "devices",
      "beta",
      "downloads",
      "redeem",
      "notifications",
    ].includes(path)
  )
    notFound();
  const returnTo = target((await searchParams).returnTo);
  return <Center path={path} returnTo={returnTo} key={path + returnTo} />;
}
