import { requireUser } from "@/lib/auth/session";
import { Portal } from "@/components/portal/portal";
export const metadata = { title: "Notificações | LaIAMAP" };
export default async function Page() {
  await requireUser();
  return <Portal section="notificacoes" />;
}
