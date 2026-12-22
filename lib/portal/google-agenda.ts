import { randomUUID } from "node:crypto";
import { defaults, type Meeting, type State, type User, type RecordRow } from "./model.ts";
import { eligible, startOf, endOf } from "./attendance.ts";
import { meetLink } from "./meeting-event.ts";

export const institution = "laia@dcomp.ufs.br";
export const calendarScope = "https://www.googleapis.com/auth/calendar.events.owned.readonly";
export const settingsScope = "https://www.googleapis.com/auth/meetings.space.settings";
export const day = 86400000;
export type Event = {
  id: string; status?: string; summary?: string; description?: string; location?: string;
  organizer?: { email?: string; self?: boolean }; eventType?: string;
  start?: { dateTime?: string }; end?: { dateTime?: string };
  hangoutLink?: string; conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  attendees?: { email?: string; resource?: boolean; organizer?: boolean; optional?: boolean }[];
};
const local = (time: number) => new Date(time - 10800000).toISOString().slice(0, 16);
export function invitedRow(p: User, date: string, now: number): RecordRow {
  return { name: p.name, teams: p.teams, actor: "Google Agenda", at: new Date(now).toISOString(),
    reason: "", notes: "", status: eligible(p, date) ? "Pendente" : "Não convocado" };
}
export function eventLink(e: Event) {
  const native = meetLink(e.hangoutLink || "") ||
    meetLink(e.conferenceData?.entryPoints?.find(p => p.entryPointType === "video")?.uri || "");
  const urls = (e.location + " " + e.description).match(/https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}\b/gi) || [];
  return { native, link: native || (new Set(urls).size === 1 ? meetLink(urls[0] || "") : "") };
}
export function importAgenda(s: State, events: Event[], now: number, min: number, max: number) {
  const accounts = new Map<string, Set<User>>();
  for (const p of Object.values(s.users)) {
    if (p.id === "root" || p.local || p.detached || p.status !== "ACTIVE") continue;
    for (const raw of [p.googleEmail, p.email, p.contact]) {
      const email = raw?.trim().toLowerCase();
      if (!email || email === institution) continue;
      if (!accounts.has(email)) accounts.set(email, new Set());
      accounts.get(email)!.add(p);
    }
  }
  const seen = new Set<string>();
  let changed = 0;
  for (const e of events) {
    const start = Date.parse(e.start?.dateTime || ""), end = Date.parse(e.end?.dateTime || "");
    if (!e.id || e.status === "cancelled" || (e.eventType && e.eventType !== "default") ||
        e.organizer?.email?.toLowerCase() !== institution ||
        !(end > min && start < max && end > start && end - start <= day)) continue;
    const { native, link } = eventLink(e);
    if (!link && !/reuni[ãa]o|assembleia|plen[áa]ria|encontro|meeting/i.test(e.summary || "") &&
        !e.attendees?.some(a => !a.resource && !a.organizer)) continue;
    const [date, time] = local(start).split("T");
    const title = (e.summary || "Reunião da LaIA").slice(0,160);
    const old = s.meetings.find(m => m.googleEvent === e.id);
    seen.add(e.id);
    if (old?.sample || old?.minutesSent || old?.minutesLease || old?.changes?.length ||
        (old && Object.values(old.records).some(r => r.history?.length || r.source === "Manual" || r.request))) continue;
    if (s.meetings.some(m => m !== old && !m.cancelled && m.date === date && m.time === time &&
        (link ? m.link === link : !m.link && m.title === title))) continue;
    const records: Meeting["records"] = {};
    let unmatched = 0;
    for (const a of e.attendees ?? []) {
      if (a.resource || a.organizer || a.email?.toLowerCase() === institution) continue;
      const users = accounts.get(a.email?.trim().toLowerCase() || "");
      if (users?.size !== 1) { unmatched++; continue; }
      const [p] = users;
      records[p.id] = { ...invitedRow(p, date, now), optionalInvite: !!a.optional };
    }
    const same = old && old.date === date && old.time === time && old.end === local(end) &&
      old.link === link && old.nativeMeet === !!native && !old.cancelled;
    if (old && same && Object.keys(old.records).length === Object.keys(records).length &&
        Object.keys(records).every(k => old.records[k] && old.records[k].optionalInvite === records[k].optionalInvite)) {
      if (old.title !== title || old.unmatched !== unmatched) changed++;
      old.title = title;
      old.unmatched = unmatched;
      continue;
    }
    const meeting: Meeting = {
      id: old?.id || randomUUID(), googleEvent: e.id, nativeMeet: !!native, unmatched,
      date, time, end: local(end), link, title, description: "", team: "", notes: "",
      monitor: true, kind: "Seleção", minimum: (s.rules ?? defaults).minimum,
      sync: link ? "Aguardando coleta" : "Sem Meet · chamada manual", records,
    };
    if (same && old) {
      meeting.transcription = old.transcription;
      meeting.setupNext = old.setupNext;
      meeting.minutesStatus = old.minutesStatus;
      meeting.transcriptionError = old.transcriptionError;
    }
    if (old) s.meetings[s.meetings.indexOf(old)] = meeting;
    else s.meetings.unshift(meeting);
    changed++;
  }
  // A ausência só significa cancelamento após ler todas as páginas da janela.
  for (const m of s.meetings) {
    if (!m.googleEvent || seen.has(m.googleEvent) || m.cancelled || m.sample || m.changes?.length ||
        m.minutesSent || m.minutesLease || startOf(m) >= max || endOf(m) <= min ||
        Object.values(m.records).some(r => r.history?.length || r.source === "Manual" || r.request)) continue;
    m.cancelled = true;
    delete m.lease;
    changed++;
  }
  return changed;
}
