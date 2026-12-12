import { requireAdmin } from "@/lib/auth/session";
import { Portal } from "@/components/portal/portal";
export const metadata = { title: "Frequência | LaIAMAP" };
export default async function Page() {
  await requireAdmin();
  return <Portal section="frequencia" />;
}
