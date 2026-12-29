import {recordCleanup} from "./capacity.ts";
import type { State } from "./model.ts";
import { transact } from "./store.ts";

const day = 86400000;

// Only transient records. Attendance, audit, assignments and warning markers
// are institutional records and are deliberately outside this cleanup.
export function purgeExpired(s: State, now = Date.now()) {
  for (const [key, job] of Object.entries(s.recallJobs ?? {})) {
    if (!(job.at < now - 4 * day)) continue;
    const m = s.meetings.find(item => item.id === job.meeting);
    if (m && ((m.minutesLease ?? 0) > now ||
      (!m.minutesSent && m.sample && m.sample.end + 3 * day > now))) continue;
    delete s.recallJobs![key];
  }
  // Give interrupted workers a day beyond their lease. Never clear delivery
  // receipts, participant history, permanent files or pending work.
  const stale = (until?: number) => until !== undefined && until <= now - day;
  if (stale(s.sheetLease)) delete s.sheetLease;
  if (s.googleAgenda && stale(s.googleAgenda.lease)) delete s.googleAgenda.lease;
  for (const m of s.meetings) {
    if (stale(m.lease)) delete m.lease;
    if (stale(m.minutesLease)) delete m.minutesLease;
    if (m.minutesSent) delete m.minutesNext;
    if (m.sample || m.transcription === "enabled") delete m.setupNext;
  }
  for (const [id, session] of Object.entries(s.sessions)) {
    const u = s.users[session.user];
    if (session.expires <= now || !u || u.status !== "ACTIVE" || u.detached || u.pending)
      delete s.sessions[id];
  }
  for (const [key, value] of Object.entries(s.attempts))
    if (value.expires <= now) delete s.attempts[key];
  for (const [key, at] of Object.entries(s.requests ?? {}))
    if (at <= now - day) delete s.requests![key];
  for (const u of Object.values(s.users))
    if (u.change && u.change.until <= now) delete u.change;
  s.claims = s.claims?.filter(c => c.expires > now && s.users[c.user]?.status === "ACTIVE");
  s.subscriptions = s.subscriptions?.filter(p => s.sessions[p.sid]?.user === p.user);
  s.jobs = s.jobs?.filter(j => {
    if (j.status === "pending") return true;
    delete j.endpoint;
    delete j.attendanceMail;
    return j.absenceWarning || j.next > now - 7 * day;
  });
}

// Runs independently of Notion, Google and the mail queue. Only the result
// of the successful optimistic transaction is counted. No identifiers in logs.
export async function collectExpired(now = Date.now()) {
  return transact(s => {
    const before = Buffer.byteLength(JSON.stringify(s));
    purgeExpired(s, now);
    const reclaimed=Math.max(0, before - Buffer.byteLength(JSON.stringify(s)));
    if(reclaimed)recordCleanup(s,now,reclaimed);
    return reclaimed;
  });
}
