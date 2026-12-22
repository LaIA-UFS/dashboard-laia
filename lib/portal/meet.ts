import { removeAssistant } from "./recall.ts";
import { unsealData } from "iron-session";
import { z } from "zod";
import { readState, transact } from "./store.ts";
import { Problem, check } from "./accounts.ts";
import { applySample, startOf, endOf } from "./attendance.ts";
import type { Meeting, Sample } from "./model.ts";
const DAY = 86400000;
export const scope = "https://www.googleapis.com/auth/meetings.space.readonly";
export async function googleToken(fields: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      ...fields,
      client_id: process.env.GOOGLE_MEET_CLIENT_ID!,
      client_secret: process.env.GOOGLE_MEET_CLIENT_SECRET!,
    }),
    signal: AbortSignal.timeout(8000),
    redirect: "error", cache: "no-store",
  });
  check(res.ok, "Reconecte o Google Meet");
  return z
    .object({
      access_token: z.string(),
      refresh_token: z.string().optional(),
      scope: z.string().optional(),
    })
    .parse(await res.json());
}
const timestamp = z
  .string()
  .datetime({ offset: true })
  .transform((x) => Date.parse(x));
const conference = z.object({
  name: z.string().regex(/^conferenceRecords\/[\w-]+$/),
  startTime: timestamp,
  endTime: timestamp.optional(),
});
const participant = z.object({
  name: z.string().regex(/^conferenceRecords\/[\w-]+\/participants\/[\w-]+$/),
  signedinUser: z
    .object({ user: z.string(), displayName: z.string().optional() })
    .optional(),
  anonymousUser: z.object({ displayName: z.string().optional() }).optional(),
});
const session = z.object({ startTime: timestamp, endTime: timestamp });
export async function collect(
  m: Pick<Meeting, "date" | "time" | "end" | "link">,
  token: string,
  signal: AbortSignal,
): Promise<Sample> {
  async function list<T>(
    path: string,
    key: string,
    schema: z.ZodType<T>,
    filter = "",
  ) {
    const rows: T[] = [];
    const seen = new Set<string>();
    let pageToken = "";
    do {
      check(!seen.has(pageToken));
      seen.add(pageToken);
      const query = new URLSearchParams({ pageSize: "100" });
      if (filter) query.set("filter", filter);
      if (pageToken) query.set("pageToken", pageToken);
      const r = await fetch(
        "https://meet.googleapis.com/v2/" + path + "?" + query,
        {
          headers: { Authorization: "Bearer " + token },
          redirect: "error", cache: "no-store",
          signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
        },
      );
      check(r.ok, "Google Meet · HTTP " + r.status);
      const data = await r.json();
      rows.push(...z.array(schema).parse(data[key] ?? []));
      pageToken = z.string().parse(data.nextPageToken ?? "");
    } while (pageToken);
    return rows;
  }
  const code = m.link?.split("/").pop();
  check(code && /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(code));
  const from = startOf(m) - 1800000,
    to = endOf(m);
  const filter =
    'space.meeting_code = "' +
    code +
    '" AND start_time >= "' +
    new Date(from).toISOString() +
    '" AND start_time < "' +
    new Date(to).toISOString() +
    '"';
  const records = (
    await list("conferenceRecords", "conferenceRecords", conference, filter)
  ).filter(
    (c) =>
      c.startTime >= from &&
      c.startTime < to &&
      (!c.endTime || c.endTime > startOf(m)),
  );
  check(
    records.length === 1,
    records.length ? "Conferências ambíguas" : "Aguardando conferência",
  );
  const c = records[0];
  check(c.endTime && c.endTime <= Date.now(), "Aguardando encerramento");
  const all = await list(c.name + "/participants", "participants", participant);
  const participants: Sample["participants"] = [];
  for (let i = 0; i < all.length; i += 4) {
    participants.push(
      ...(await Promise.all(
        all.slice(i, i + 4).map(async (p) => {
          check(p.name.startsWith(c.name + "/participants/"));
          const sessions = await list(
            p.name + "/participantSessions",
            "participantSessions",
            session,
          );
          check(sessions.length, "Aguardando sessões");
          return {
            key: p.name.split("/").pop()!,
            user: p.signedinUser?.user,
            label:
              p.signedinUser?.displayName ||
              p.anonymousUser?.displayName ||
              "Sem identificação",
            intervals: sessions
              .map((x) => [x.startTime, x.endTime] as [number, number])
              .sort((a, b) => a[0] - b[0]),
          };
        }),
      )),
    );
  }
  return {
    conference: c.name,
    start: c.startTime,
    end: c.endTime,
    participants: participants.sort((a, b) => a.key.localeCompare(b.key)),
  };
}
export async function refreshGrant(secret?: string) {
  check(secret, "Conecte a conta institucional");
  const { refresh } = await unsealData<{ refresh: string }>(secret, {
    password: process.env.SESSION_SECRET!,
    ttl: 0,
  });
  check(refresh, "Reconecte o Meet");
  return googleToken({ refresh_token: refresh, grant_type: "refresh_token" });
}
export async function accessToken(secret?: string) {
  return (await refreshGrant(secret)).access_token;
}
export async function reconcile(id?: string, live = false) {
  const now = Date.now();
  const due = (m: Meeting) =>
    m.monitor &&
    m.link &&
    !m.cancelled &&
    (live ? startOf(m) : endOf(m)) <= now &&
    (!m.lease || m.lease < now) &&
    (!id || m.id === id) &&
    ((id && !live) || !m.next || m.next <= now) &&
    now - endOf(m) < 30 * DAY;
  const signal = AbortSignal.timeout(50000);
  const meetings = (await readState()).meetings
    .filter(due)
    .sort((a, b) => (a.checked || 0) - (b.checked || 0));
  let token = "",
    credential = "";
  for (const item of meetings) {
    if (signal.aborted) break;
    const lease = now + 90000;
    const job = await transact((s) => {
      const m = s.meetings.find((x) => x.id === item.id);
      if (!m || !due(m)) return;
      m.lease = lease;
      return { m, secret: s.meetToken };
    });
    if (!job) continue;
    try {
      if (!token || credential !== job.secret) {
        token = await accessToken(job.secret);
        credential = job.secret!;
      }
      const sample = await collect(job.m, token, signal);
      await transact((s) => {
        const m = s.meetings.find((x) => x.id === item.id);
        if (
          !m ||
          m.lease !== lease ||
          m.cancelled ||
          s.meetToken !== job.secret
        )
          return;
        const filtered = {...sample};
        removeAssistant(s,m,filtered);
        applySample(s, m, filtered, Date.now());
        m.checked = Date.now();
        delete m.lease;
      });
    } catch (e) {
      const error =
        e instanceof Problem
          ? e.message
          : "Não foi possível consolidar as sessões";
      console.warn("Meet indisponível para consolidação");
      await transact((s) => {
        const m = s.meetings.find((x) => x.id === item.id);
        if (!m || m.lease !== lease) return;
        delete m.lease;
        m.checked = Date.now();
        m.sync = error;
        m.attempts = (m.attempts || 0) + 1;
        m.next =
          Date.now() +
          ((now < endOf(m) + 900000 || error === "Aguardando encerramento") &&
          [
            "Aguardando conferência",
            "Aguardando encerramento",
            "Aguardando sessões",
            "Não foi possível consolidar as sessões",
          ].includes(error)
            ? 60000
            : Math.min(
                now < endOf(m) + 3600000 ? 300000 : DAY,
                60000 * 2 ** Math.min(m.attempts, 10),
              ));
      });
    }
  }
  if (id) return;
  await transact((s, blobs) => {
    for (const m of s.meetings) {
      if (now - endOf(m) > 30 * DAY && m.link) {
        delete m.original;
        delete m.matches;
        delete m.resolved;
        if (m.sample) m.sample.participants = [];
        if (m.sync !== "Processada") m.sync = "Prazo de coleta encerrado";
      }
      for (const row of Object.values(m.records))
        if (
          row.request &&
          now - Date.parse(row.request.at) > 180 * DAY &&
          row.status !== "Justificativa em análise"
        ) {
          for (const f of row.request.files) blobs[f.id] = null;
          row.request.files = [];
          row.request.description = "Prazo de retenção encerrado";
        }
    }
  });
}
