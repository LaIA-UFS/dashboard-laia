import {scheduleMeet, resumeAgenda} from "@/lib/portal/meet-queue";
import { syncAgenda } from "@/lib/portal/agenda-sync";
import {syncSheet} from "@/lib/portal/sheet";
import {reconcile} from "@/lib/portal/meet";
import { collectExpired } from "@/lib/portal/retention";
import {refreshScores} from "@/lib/portal/performance";
import { scheduled, calendar } from "@/lib/portal/calendar";
import { getNotionConfig } from "@/lib/notion/config";
import { loadMemberProfile } from "@/lib/forms/notion-profile";
import {
  createResponseStore,
  getResponseStoreConfig,
} from "@/lib/forms/response-store";
import { freshState } from "@/lib/portal/directory";
import { transact } from "@/lib/portal/store";
import { reminders } from "@/lib/portal/access";
import { dispatch } from "@/lib/portal/dispatch";
export const maxDuration = 120;
export async function GET(r: Request) {
  if (
    !process.env.CRON_SECRET ||
    r.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 401 });
  // Restore the calendar independently of reminders, retention and grading.
  if (new URL(r.url).searchParams.get("agenda") === "resume") {
    await resumeAgenda();
    await syncAgenda();
    await scheduleMeet(undefined, true);
    return new Response(null, { status: 204 });
  }
  const checkOnly = new URL(r.url).searchParams.get("check") === "1";
  if (!checkOnly) {
    const reclaimedBytes = await collectExpired();
    console.info("portal.gc", { reclaimedBytes });
  }
  const state = await freshState();
  if (checkOnly) {
    const people = Object.values(state.users).filter(
      (p) => p.id !== "root" && !p.local,
    );
    const active = people.filter((p) => p.status === "ACTIVE" && !p.detached);
    const config = getNotionConfig(),
      storage = getResponseStoreConfig();
    const user = active.find((p) => p.email);
    if (!storage || !user || !process.env.NOTION_FORM_TOKEN)
      return new Response(null, { status: 503 });
    const [{ profile }] = await Promise.all([
      loadMemberProfile(
        {
          members: config.members,
          token: process.env.NOTION_FORM_TOKEN.trim(),
        },
        user.id,
      ),
      createResponseStore(storage, config.members).readFormState(user.id),
    ]);
    return Response.json(
      {
        profile: !!profile.revision,
        active: active.length,
        suspended: people.filter((p) => p.status === "SUSPENDED").length,
        detached: people.filter((p) => p.detached).length,
        contacts: active.filter((p) => p.contact).length,
        calendar: calendar(state, state.users.root).length,
        due: active.reduce((n, p) => n + scheduled(state, p).length, 0),
        pending: state.jobs?.filter((j) => j.status === "pending").length || 0,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
  await resumeAgenda();
  await reconcile();
  await transact((s) => {
    refreshScores(s);
    for (const u of Object.values(s.users))
      if (u.status === "ACTIVE") reminders(s, u);
  });
  await Promise.all([dispatch(),syncSheet(),scheduleMeet()]);
  return new Response(null, { status: 204 });
}
