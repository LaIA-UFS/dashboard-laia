import { requireUser } from "@/lib/auth/session";
import { destinations } from "@/lib/portal/ouvidoria";
import OmbudsmanForm from "./form";

export const metadata = {
  title: "Ouvidoria | LaIAMAP",
  referrer: "no-referrer" as const,
};
export default async function Page() {
  const { state, trial, user } = await requireUser();
  const teams = trial
    ? state.teams.filter((t) => t !== "Exec")
    : [...destinations(state).keys()];
  return (
    <OmbudsmanForm
      teams={teams.sort((a, b) => a.localeCompare(b, "pt-BR"))}
      simulation={!!trial}
      disabled={user.id === "root" || !!user.local}
    />
  );
}
