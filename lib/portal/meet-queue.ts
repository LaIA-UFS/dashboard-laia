import { syncAgenda } from "./agenda-sync.ts";
import { send } from "@vercel/queue";
import { readState, transact } from "./store.ts";
import { startOf, endOf } from "./attendance.ts";
import { calendarScope, settingsScope } from "./google-agenda.ts";
import { reconcile, refreshGrant, scope } from "./meet.ts";
import { syncSheet } from "./sheet.ts";
import { dispatch } from "./dispatch.ts";
import { pressure } from "./capacity.ts";
import { maintain } from "./maintenance.ts";
import type { Meeting,State } from "./model.ts";

// Upgrade an existing institutional connection only when Google confirms the grants.
let lastProbe = 0;
export async function resumeAgenda() {
  if (process.env.VERCEL_ENV !== "production") return;
  await recoverAgendaGrant();
  const build = process.env.VERCEL_DEPLOYMENT_ID;
  if (build) await transact(s => {
    if (s.googleAgenda) s.googleAgenda.worker = build;
  });
  await scheduleAgenda(true);
}
export async function recoverAgendaGrant() {
  const { meetToken, googleAgenda } = await readState();
  if (!meetToken) return;
  if (!googleAgenda?.settings && Date.now() - lastProbe > 300000) {
    lastProbe = Date.now();
    const grant = await refreshGrant(meetToken).catch(() => undefined);
    const scopes = new Set(grant?.scope?.split(" "));
    if (scopes.has(scope) && scopes.has(calendarScope)) {
      await transact(s => {
        if (s.meetToken !== meetToken) return;
        s.googleAgenda ??= { since: Date.now(), settings: false };
        if (scopes.has(settingsScope)) s.googleAgenda.settings = true;
      });
    }
  }
}

export function agendaSlots(now: number, immediate: boolean) {
  const minute = 60000;
  const next = (Math.floor(now / minute) + 1) * minute;
  // Seed beyond the previous three-minute cycle. Keys collapse overlapping jobs.
  return immediate ? [now, next, next + minute, next + 2 * minute, next + 3 * minute] : [next];
}
export async function scheduleAgenda(immediate = false) {
  if (process.env.VERCEL_ENV !== "production" || !(await readState()).googleAgenda) return;
  await enqueueAgenda(immediate);
}
export function agendaInterval(s:State,now:number){
 const level=pressure(s,now);
 if(level<75||s.meetings.some(m=>!m.cancelled&&m.link&&(
 (startOf(m)-now<45*60000&&endOf(m)+60*60000>now)||
 (m.sample&&!m.minutesSent&&m.sample.end+3*day>now&&(m.minutesNext??0)<=now+15*60000))))return 1;
 return level>=95?15:level>=85?5:3;
}
async function enqueueAgenda(immediate: boolean,interval=1) {
  const now = Date.now();
  await Promise.all(agendaSlots(now, immediate).map(slot=>interval===1?slot:Math.ceil(slot/(interval*60000))*interval*60000).map(at =>
    send("meet-attendance", { id: "agenda", at }, {
      delaySeconds: Math.ceil((at - now) / 1000), retentionSeconds: 3600,
      idempotencyKey: ["agenda", process.env.VERCEL_DEPLOYMENT_ID, at].join("-"),
    })
  ));
}

const day = 86400000;
export function nextCheck(m: Meeting, now: number) {
  if (!m.monitor || !m.link || m.cancelled || now > endOf(m) + 2 * day) return;
  const at = Math.max(startOf(m) + 60000, m.next || 0, m.lease || 0);
  if (at > now + 3 * day || at > endOf(m) + 2 * day) return;
  return at;
}

export async function scheduleMeet(id?: string, nearOnly = false,interval=1) {
  if (process.env.VERCEL_ENV !== "production") return;
  const s = await readState();
  if (!s.meetToken) return;
  const now = Date.now();
  for (const m of s.meetings) {
    if (id && m.id !== id) continue;
    const at = nextCheck(m, now);
    if (at === undefined || (nearOnly && at > now + (interval+1)*60000)) continue;
    await send(
      "meet-attendance",
      { id: m.id, at },
      {
        delaySeconds: Math.max(0, Math.ceil((at - now) / 1000)),
        retentionSeconds: 4 * 86400,
        idempotencyKey: [m.id, at, m.checked || 0].join("-"),
      },
    );
  }
}

export async function processMeeting({ id, at }: { id: string; at: number }) {
  if (process.env.VERCEL_ENV !== "production") return;
  if (id === "agenda") {
    const state=await readState();
    const agenda=state.googleAgenda;
    if (!agenda || (agenda.worker && agenda.worker !== process.env.VERCEL_DEPLOYMENT_ID)) return;
    const now=Date.now();
    const interval=agendaInterval(state,now);
    await enqueueAgenda(false,interval);
    if(now-(state.capacity?.lastCheck??0)>=3600000&&(state.capacity?.lease??0)<=now)
      await maintain(false,now).catch(()=>console.warn("portal.capacity.unavailable"));
    if(interval>1&&agenda.last&&now-agenda.last<(interval-0.25)*60000)return;
    await syncAgenda();
    await scheduleMeet(undefined, true,interval);
    return;
  }
  const m = (await readState()).meetings.find((x) => x.id === id);
  if (!m || nextCheck(m, Date.now()) !== at) return;
  if (Date.now() < at) throw Error("Consulta antecipada");
  await reconcile(id, true);
  await scheduleMeet(id);
  const updated = (await readState()).meetings.find((x) => x.id === id);
  if (updated?.googleEvent && updated.sample && !m.sample) await scheduleAgenda(true);
  if (updated?.sample && updated.checked !== m.checked)
    await Promise.all([dispatch(), syncSheet()]);
}
