import { requireAdmin } from "@/lib/auth/session";
import { Portal } from "@/components/portal/portal";
export const metadata = { title: "Gestão de membros | LaIAMAP" };
export default async function Page() {
  await requireAdmin();
  return <Portal section="gestao" />;
}
