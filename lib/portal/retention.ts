import type { State } from "./model.ts";

const day = 86400000;

// Only transient records. Attendance, audit, assignments and warning markers
// are institutional records and are deliberately outside this cleanup.
export function purgeExpired(s: State, now = Date.now()) {
  for (const [key, job] of Object.entries(s.recallJobs ?? {}))
    if (job.at < now - 4 * day) delete s.recallJobs![key];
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
