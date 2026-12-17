import { redirect } from "next/navigation";
import { currentAdmin } from "@/platform/auth";
import { Login } from "../forms";

export default async function LoginPage() {
  const admin = await currentAdmin().catch(() => null);
  if (admin) redirect("/admin");
  return <div className="admin-panel admin-login">
    <h1>管理員登入</h1>
    <Login />
  </div>;
}
