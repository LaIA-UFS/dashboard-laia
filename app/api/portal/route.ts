import {pressure} from "@/lib/portal/capacity";
import {showAttendance} from "@/lib/portal/previews";
import { canRecordAttendance } from "@/lib/portal/model";
import { fileTicket, verifyTicket } from "@/lib/portal/download";
import { verifyOrigin, readForm } from "@/lib/portal/request";
import { syncSheet } from "@/lib/portal/sheet";
import { scheduleMeet, resumeAgenda } from "@/lib/portal/meet-queue";
import { reconcile } from "@/lib/portal/meet";
export const maxDuration = 120;
import { after } from "next/server";
import { dispatch } from "@/lib/portal/dispatch";
import { getSession } from "@/lib/auth/session";
import { mutate } from "@/lib/portal/actions";
import { current, Problem, syncDirectory } from "@/lib/portal/accounts";
import { projectView, reminders, canOpen } from "@/lib/portal/access";
import { readValue, transact } from "@/lib/portal/store";
import { readDatabase } from "@/lib/services/member-service";
import { ZodError } from "zod";

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
function failure(e: unknown) {
  if (e instanceof Problem) return json({ error: e.message }, e.status);
  if (e instanceof ZodError || e instanceof SyntaxError)
    return json({ error: "Confira os campos, datas e links informados." }, 400);
  return json({ error: "Serviço indisponível. Tente novamente." }, 503);
}
export async function GET(request: Request) {
  try {
    const session = await getSession();
    if (!session) return json({ error: "Entre novamente." }, 401);
    const query = new URL(request.url).searchParams;
    const opening = query.has("open");
    const file = query.get(opening ? "open" : "file");
    if (file) {
      const doc = canOpen(
        session.state,
        current(session.state, session.sid),
        file,
      );
      if (opening) {
        const params = fileTicket(session.sid, doc.id, query.has("download"));
        return new Response(null, {
          status: 307,
          headers: {
            Location: "/api/portal?" + params.toString(),
            "Cache-Control": "private, no-store",
          },
        });
      }
      verifyTicket(session.sid, query);
      const bytes = await readValue(doc.id, session.trial);
      if (!bytes) throw new Problem("Documento indisponível.", 404);
      return new Response(new Uint8Array(Buffer.from(bytes, "base64")), {
        headers: {
          "Content-Type": doc.mime || "application/pdf",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "frame-ancestors 'self'",
          "Content-Disposition":
            (query.has("download") ? "attachment" : "inline") +
            "; filename*=UTF-8''" +
            encodeURIComponent(doc.name),
        },
      });
    }
    const section = query.get("section") || "contador";
    if (section === "frequencia" && !showAttendance(session.user))
      throw new Problem();
    const fetchView = (s: typeof session.state) => {
      const user = current(s, session.sid);
      const view = projectView(s, user, section);
      if(session.trial)view.me.trial=true;
      return section === "contador"
        ? { unread: view.unread, user: user.id }
        : view;
    };
    const count = session.state.notices.length;
    reminders(session.state, current(session.state, session.sid));
    const state =
      count === session.state.notices.length
        ? session.state
        : await transact((s) => {
            reminders(s, current(s, session.sid));
            return s;
          }, session.trial);
    if (
      !session.trial &&
      state.jobs?.some((j) => j.status === "pending" && j.next <= Date.now())
    )
      after(dispatch);
    if (!session.trial && state.meetToken && (section === "frequencia" || section === "calendario") &&
        canRecordAttendance(session.user) && session.user.role === "EXECUTIVE" &&
        (Date.now() - (state.googleAgenda?.last || 0) > (pressure(state)>=95?1200000:pressure(state)>=85?600000:300000) ||
          (state.googleAgenda && state.googleAgenda.worker !== process.env.VERCEL_DEPLOYMENT_ID)) &&
        (state.googleAgenda?.lease || 0) <= Date.now())
      after(resumeAgenda);
    const etag = '"' + state.rev + "-" + session.user.id + "-" + section + '"';
    const headers = {
      "Cache-Control": "private, no-store",
      ETag: etag,
      "X-Laia-Mode":String(pressure(state)),
      Vary: "Cookie",
    };
    if (request.headers.get("if-none-match") === etag)
      return new Response(null, { status: 304, headers });
    return Response.json(fetchView(state), { headers });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session) return json({ error: "Entre novamente." }, 401);
    verifyOrigin(request);
    const data = await readForm(request, 3300000);
    const input = JSON.parse(String(data.get("input")));
    if (input?.viewer !== session.user.id)
      throw new Problem("A sessão mudou. Recarregue a página.", 409);
    const files = data
      .getAll("files")
      .filter((f): f is File => typeof f !== "string" && !!f.size);
    if (input?.action === "sync") {
      if (session.trial || session.user.role !== "EXECUTIVE") throw new Problem();
      const db = await readDatabase();
      return json(await syncDirectory(db.membros, db.projetos, session.sid));
    }
    const result = await mutate(session.sid, input, files, session.trial);
    if (!session.trial && input.action === "match")
      after(() => scheduleMeet());
    if (
      !session.trial &&
      [
        "deleteEvent",
        "attendance",
        "justify",
        "review",
        "cancelMeeting",
        "match",
      ].includes(input.action)
    )
      after(syncSheet);
    if (!session.trial && input.action === "reprocess")
      after(async () => {
        await reconcile(input.id);
        await scheduleMeet(input.id);
        await Promise.all([dispatch(), syncSheet()]);
      });
    if (
      !session.trial &&
      [
        "attendance",
        "justify",
        "review",
        "cancelMeeting",
        "match",
        "event",
        "task",
        "advance",
        "approval",
      ].includes(input.action)
    )
      after(dispatch);
    return json(result);
  } catch (e) {
    return failure(e);
  }
}
