import { requireUser } from "@/lib/auth/session";
import { currentScore } from "@/lib/portal/performance";
import { Portal } from "@/components/portal/portal";
import { Profile } from "@/components/portal/profile";
export const metadata = { title: "Meu perfil | LaIAMAP" };
export default async function Page({ searchParams }: { searchParams: Promise<{ minhaFrequencia?: string }> }) {
  const { user, state } = await requireUser();
  if (user.id !== "root" && (await searchParams).minhaFrequencia === "1")
    return <Portal section="individual" />;
  const technicalScore =
    user.id === "root" ? null : currentScore(state, user.id);
  return <Profile me={user} technicalScore={technicalScore} googleEmail={state.users[user.id]?.googleEmail} />;
}
