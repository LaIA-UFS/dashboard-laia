import {pressure} from "@/lib/portal/capacity";
import FinanceNotice from "@/components/finance-notice";
import { cookies } from "next/headers";
import { AppFrame } from "@/components/app-frame";
import { requireUser } from "@/lib/auth/session";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user,preview,state } = await requireUser();
  const collapsed =
    (await cookies()).get("laia-sidebar")?.value === "collapsed";
  return (
    <AppFrame initialMode={pressure(state)} previewLabel={preview?.label} user={user} initiallyCollapsed={collapsed}>
      {children}
      {preview?.due && <FinanceNotice simulation/>}
      {!user.trial && user.id !== "root" && <FinanceNotice key={user.id} />}
    </AppFrame>
  );
}
