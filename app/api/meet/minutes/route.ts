import { getSession } from "@/lib/auth/session";
import { canRecordAttendance } from "@/lib/portal/model";
import { check, Problem } from "@/lib/portal/accounts";
import { readForm, verifyOrigin } from "@/lib/portal/request";
import { sendMinutes } from "@/lib/portal/minutes-job";

export const maxDuration = 60;
export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const session = await getSession();
    check(session && !session.trial && canRecordAttendance(session.user));
    const data = await readForm(request, 800000);
    const id = data.get("meeting"), text = data.get("transcript");
    check(data.get("viewer") === session.user.id && typeof id === "string" &&
      typeof text === "string" && text.trim().length >= 20 && text.length <= 350000);
    const ok = await sendMinutes(id, {sid: session.sid, lines: text.split(/\r?\n/)});
    return Response.json({ ok }, { status: ok ? 200 : 409 });
  } catch (e) {
    return Response.json({ok:false}, {status: e instanceof Problem ? e.status : 400});
  }
}
