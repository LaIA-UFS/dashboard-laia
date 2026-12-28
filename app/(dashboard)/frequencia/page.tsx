
import { redirect } from "next/navigation";
import { showAttendance } from "@/lib/portal/previews";
import { requireUser } from "@/lib/auth/session";
import { Portal } from "@/components/portal/portal";
export const metadata = { title: "Frequência | LaIAMAP" };
export default async function Page() {
  const { user } = await requireUser();
  if (!showAttendance(user)) redirect("/perfil");
  return <Portal section="frequencia" />;
}
