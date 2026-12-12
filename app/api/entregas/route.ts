import { freshState } from "@/lib/portal/directory";
import { transact } from "@/lib/portal/store";
import { reminders } from "@/lib/portal/access";
import { dispatch } from "@/lib/portal/dispatch";
export async function GET(r: Request) {
  if (
    !process.env.CRON_SECRET ||
    r.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 401 });
  await freshState();
  await transact((s) => {
    for (const u of Object.values(s.users))
      if (u.status === "ACTIVE") reminders(s, u);
  });
  await dispatch();
  return new Response(null, { status: 204 });
}
