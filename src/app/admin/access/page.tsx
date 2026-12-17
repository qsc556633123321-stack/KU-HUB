import { currentAdmin } from "@/platform/auth";
import { redirect, notFound } from "next/navigation";
import Access from "./access";
import "./access.css";
export default async function AccessPage({
  searchParams,
}: {
  searchParams: Promise<{ member?: string }>;
}) {
  const admin = await currentAdmin();
  if (!admin) redirect("/admin/login");
  if (admin.role !== "owner") notFound();
  return (
    <Access
      csrf={admin.csrf}
      initialMember={(await searchParams).member || ""}
      fresh={admin.freshMfa}
    />
  );
}
