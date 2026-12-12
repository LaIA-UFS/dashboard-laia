import { cookies } from "next/headers";
import { AppFrame } from "@/components/app-frame";
import { requireUser } from "@/lib/auth/session";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();
  const collapsed = (await cookies()).get("laia-sidebar")?.value === "collapsed";
  return <AppFrame user={user} initiallyCollapsed={collapsed}>{children}</AppFrame>;
}
