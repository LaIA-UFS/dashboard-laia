import { cloudTranscript } from "./recall.ts";
import { readTranscript } from "./google-artifacts.ts";
import { attendanceList, excerpts, minutesPdf } from "./minutes.ts";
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
  let sent = false, preliminary = false, status = job.attendanceSent ? "Presenças enviadas · aguardando transcrição" : "Aguardando transcrição";
  try {
    let lines = "lines" in source ? source.lines :
      await readTranscript(job.sample!.conference, source.token, AbortSignal.timeout(30000)).catch(() => []);
    if ("token" in source && !excerpts(lines).length)
      lines = await cloudTranscript(job).catch(() => []);
    preliminary = !excerpts(lines).length;
    if (preliminary && ("lines" in source || job.attendanceSent || !job.sample?.participants.length)) return false;
    const pdf = await minutesPdf(job, lines, preliminary);
    const fresh = await readState();
    if ("sid" in source) check(canRecordAttendance(current(fresh, source.sid)));
    else if (!fresh.googleAgenda || fresh.meetToken !== source.secret) return false;
    if (!fresh.meetings.some(m => m.id === id && !m.cancelled && !m.minutesSent && m.minutesLease === lease)) return false;
    const title = preliminary ? "Presenças e minuta preliminar" : "Minuta de ata e presenças";
    await deliver(institution, "[LaIA] " + title + " — " + job.title + " — " + job.date,
      attendanceList(job) + "\n\n" + (preliminary
        ? "O PDF registra os horários e a chamada. Se a transcrição ficar disponível nos próximos três dias, enviaremos a minuta atualizada."
        : "Segue a minuta em PDF para conferência da Secretaria Geral antes da assinatura."),
      "Conferir chamada", "/frequencia", (preliminary ? "presenca-" : "ata-") + id,
      { filename: "Ata_Reuniao_" + job.date.split("-").reverse().join("_") + ".pdf", content: pdf });
    sent = true;
    status = preliminary ? "Presenças enviadas · aguardando transcrição" : "Minuta e presenças enviadas";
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
      if (sent) m.attendanceSent = Date.now();
      if (sent && !preliminary) m.minutesSent = Date.now();
      else if (age >= 2 * day) { m.minutesNext = now + 3600000; status = "Minuta pendente · envie a transcrição para revisão"; }
      else m.minutesNext = now + (age < 3600000 ? 60000 : 1800000);
      m.minutesStatus = m.transcriptionError && !m.minutesSent && m.attendanceSent
        ? "Presenças enviadas · " + m.transcriptionError : status;
    });
  }
}
