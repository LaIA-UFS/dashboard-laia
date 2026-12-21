import { readTranscript } from "./google-artifacts.ts";
import { minutesPdf } from "./minutes.ts";
import { deliver } from "./mail.ts";
import { readState, transact } from "./store.ts";
import { day, institution } from "./google-agenda.ts";
import { canRecordAttendance } from "./model.ts";
import { current, check } from "./accounts.ts";
import { endOf } from "./attendance.ts";

export async function sendMinutes(id: string, source: { sid: string; lines: string[] } | { token: string; secret: string }) {
  const now = Date.now(), lease = now + 120000;
  const job = await transact(s => {
    if ("sid" in source) check(canRecordAttendance(current(s, source.sid)));
    else if (s.meetToken !== source.secret || !s.googleAgenda) return;
    const m = s.meetings.find(x => x.id === id);
    if (!m || m.cancelled || m.minutesSent || (m.minutesLease || 0) > now ||
        !(m.sample ? m.sample.end <= now : m.end && endOf(m) <= now)) return;
    if ("token" in source && (!m.googleEvent || !m.sample || (m.minutesNext || 0) > now)) return;
    m.minutesLease = lease;
    m.minutesStatus = "Preparando minuta";
    return m;
  });
  if (!job) return false;
  let sent = false, status = "Aguardando transcrição do Meet";
  try {
    const lines = "lines" in source ? source.lines :
      await readTranscript(job.sample!.conference, source.token, AbortSignal.timeout(30000));
    if (!lines.length) return false;
    const pdf = await minutesPdf(job, lines);
    const fresh = await readState();
    if ("sid" in source) check(canRecordAttendance(current(fresh, source.sid)));
    else if (fresh.meetToken !== source.secret) return false;
    if (!fresh.meetings.some(m => m.id === id && !m.cancelled && !m.minutesSent && m.minutesLease === lease)) return false;
    await deliver(institution, "[LaIA] Minuta de ata · " + job.title + " · " + job.date,
      "Segue a minuta em PDF para revisão da Secretaria Geral. Confira os trechos selecionados, as deliberações e a lista de presenças antes da assinatura." +
      (job.unmatched ? " Há convidados sem correspondência no cadastro." : ""),
      "Conferir chamada", "/frequencia", "ata-" + id,
      { filename: "Ata_Reuniao_" + job.date.split("-").reverse().join("_") + ".pdf", content: pdf });
    sent = true;
    status = "Minuta enviada à LaIA";
    return true;
  } catch {
    status = "Falha ao obter transcrição, gerar ou enviar a minuta";
    return false;
  } finally {
    await transact(s => {
      const m = s.meetings.find(x => x.id === id);
      if (!m || m.minutesLease !== lease) return;
      delete m.minutesLease;
      const age = now - (m.sample?.end ?? endOf(m));
      if (sent) m.minutesSent = Date.now();
      else if (age >= 2 * day) { m.minutesNext = now + 2 * day; status = "Minuta pendente · envie a transcrição para revisão"; }
      else m.minutesNext = now + (age < 3600000 ? 120000 : 3600000);
      m.minutesStatus = status;
    });
  }
}
