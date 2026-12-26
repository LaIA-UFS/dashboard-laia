import { eligibleRoom, joinActiveRoom } from "./recall.ts";
import { readState, transact } from "./store.ts";
import { accessToken } from "./meet.ts";
import { day, importAgenda } from "./google-agenda.ts";
import { listAgenda, enableTranscription } from "./google-artifacts.ts";
import { sendMinutes } from "./minutes-job.ts";
import { endOf, startOf } from "./attendance.ts";
import { syncSheet } from "./sheet.ts";

export async function syncAgenda() {
  const now = Date.now(), lease = now + 110000;
  const job = await transact(s => {
    const a = s.googleAgenda;
    if (!a || !s.meetToken || (a.lease || 0) > now) return;
    a.lease = lease;
    return { secret: s.meetToken, settings: a.settings, since: a.since };
  });
  if (!job) return;
  let error: string | undefined;
  let imported = false;
  try {
    const token = await accessToken(job.secret);
    const signal = AbortSignal.timeout(45000);
    const min = Math.max(job.since, now - 2 * day), max = now + 90 * day;
    let changed = 0;
    try {
      const events = await listAgenda(token, min, max, signal);
      changed = await transact(s => {
        if (s.meetToken !== job.secret || s.googleAgenda?.lease !== lease) return 0;
        return importAgenda(s, events, now, min, max);
      });
      imported = true;
    } catch {
      error = "Falha na leitura da agenda. Confira a autorização e a API Google Calendar.";
    }
    const snapshot = await readState();
    if (snapshot.meetToken !== job.secret || snapshot.googleAgenda?.lease !== lease) return;
    const meetings = snapshot.meetings.filter(m => m.googleEvent && !m.cancelled && m.link)
      .sort((a,b) => startOf(a)-startOf(b));
    if ((snapshot.attendeeKey || snapshot.recallKey) && !error) {
      await Promise.allSettled(meetings.filter(m=>eligibleRoom(m,now)).map(m=>joinActiveRoom(m,token,signal)));
    }
    const setup = meetings.filter(m => m.nativeMeet && !m.sample && endOf(m)>now &&
      m.transcription !== "enabled" && (m.setupNext || 0) <= now).slice(0,5);
    if (job.settings && !error) for (const m of setup) {
      if (signal.aborted) break;
      let enabled = false;
      try {
        await enableTranscription(m.link!, token, signal);
        enabled = true;
      } catch { /* A frequência funciona mesmo sem licença para transcrever. */ }
      await transact(s => {
        if (s.meetToken !== job.secret) return;
        const item = s.meetings.find(x => x.id === m.id && x.link === m.link && !x.cancelled);
        if (!item) return;
        item.transcription = enabled ? "enabled" : "unavailable";
        item.setupNext = now + (startOf(item) - now < 3600000 ? 5 * 60000 : 3600000);
      });
    }
    const due = meetings.filter(m => m.sample && !m.minutesSent &&
      now - m.sample.end < 3 * day && (m.minutesNext || 0) <= now);
    await Promise.all([
      changed ? syncSheet() : undefined,
      ...due.sort((a,b) => Number(!!a.attendanceSent) - Number(!!b.attendanceSent) || (a.minutesNext || 0) - (b.minutesNext || 0)).slice(0,3).map(m => sendMinutes(m.id, { token, secret: job.secret })),
    ]);
  } catch {
    error = "Falha na sincronização. Verifique a conexão com a conta da LaIA.";
  } finally {
    await transact(s => {
      if (s.googleAgenda?.lease !== lease) return;
      delete s.googleAgenda.lease;
      if (s.meetToken !== job.secret) return;
      if (imported) s.googleAgenda.last = now;
      s.googleAgenda.error = error;
    });
  }
}
