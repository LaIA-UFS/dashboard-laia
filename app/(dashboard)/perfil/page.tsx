import { requireUser } from "@/lib/auth/session";
import { currentScore } from "@/lib/portal/performance";
import { Profile } from "@/components/portal/profile";
export const metadata = { title: "Meu perfil | LaIAMAP" };
export default async function Page() {
  const { user, state } = await requireUser();
  const technicalScore =
    user.id === "root" ? null : currentScore(state, user.id);
  return <Profile me={user} technicalScore={technicalScore} googleEmail={state.users[user.id]?.googleEmail} />;
}
