import { requireUser } from "@/lib/auth/session";
import { Profile } from "@/components/portal/profile";
export const metadata = { title: "Meu perfil | LaIAMAP" };
export default async function Page() {
  const { user } = await requireUser();
  return <Profile me={user} />;
}
