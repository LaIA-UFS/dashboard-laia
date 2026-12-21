
import { redirect } from "next/navigation";
import { canRecordAttendance } from "@/lib/portal/model";
import { requireUser } from "@/lib/auth/session";
import { Portal } from "@/components/portal/portal";
export const metadata = { title: "Frequência | LaIAMAP" };
export default async function Page() {
  const { user } = await requireUser();
  if (!canRecordAttendance(user)) redirect("/perfil");
  return <Portal section="frequencia" />;
}
