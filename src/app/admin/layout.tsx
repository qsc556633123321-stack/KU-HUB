import Link from "next/link";
import { currentAdmin } from "@/platform/auth";
import { modules, type Module } from "./modules";
import { Logout } from "./forms";
import "./admin.css";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await currentAdmin().catch(() => null);
  return <div className="admin-layout">
    <aside className="admin-sidebar">
      <Link href="/admin" className="admin-brand">KUHUB 管理平台</Link>
      {admin && <>
        <nav aria-label="管理功能">
          <Link href="/admin">總覽</Link><Link href="/admin/security">登入安全</Link>{admin.role==="owner"&&<><Link href="/admin/mail">郵件佇列</Link><Link href="/admin/access">授權管理</Link></>}
          {["admin","owner"].includes(admin.role)&&<Link href="/admin/users">會員管理</Link>}
          {admin.role==="owner"&&<Link href="/admin/applications">應用程式</Link>}
          {(Object.keys(modules) as Module[]).filter((item) =>
            item === "admins" ? admin.role === "owner" : item !== "audit" || ["admin", "owner"].includes(admin.role)
          ).map((item) => <Link key={item} href={`/admin/${item}`}>{modules[item]}</Link>)}
        </nav>
        <Logout csrf={admin.csrf} />
      </>}
      <Link href="/">回公開網站</Link>
    </aside>
    <section className="admin-main">{children}</section>
  </div>;
}

