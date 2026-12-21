import { randomUUID } from "node:crypto";
import { audit, check } from "./accounts.ts";
import { notify } from "./access.ts";
import { ledger, refreshScores } from "./performance.ts";
import {
  canRecordAttendance,
  defaults,
  stats,
  type Meeting,
  type State,
  type RecordRow,
  type Sample,
  type User,
} from "./model.ts";
export const startOf = (m: Pick<Meeting, "date" | "time">) =>
  Date.parse(m.date + "T" + m.time + ":00-03:00");
export const endOf = (m: Pick<Meeting, "date" | "time" | "end">) =>
  m.end ? Date.parse(m.end + ":00-03:00") : startOf(m);
export function eligible(u: User, date: string) {
  const joined = u.since?.split("/").reverse().join("-");
  return (
    u.status === "ACTIVE" &&
    !u.detached &&
    !u.local &&
    (!joined || joined <= date)
  );
}
export function consolidate(
  intervals: [number, number][],
  start: number,
  end: number,
) {
  check(end > start);
  const merged: [number, number][] = [];
  for (const [a, b] of intervals.slice().sort((x, y) => x[0] - y[0])) {
    check(Number.isFinite(a) && Number.isFinite(b) && b >= a);
    const l = Math.max(a, start),
      r = Math.min(b, end);
    if (r <= l) continue;
    const last = merged.at(-1);
    if (last && last[1] >= l) last[1] = Math.max(last[1], r);
    else merged.push([l, r]);
  }
  const duration = merged.reduce((n, [a, b]) => n + b - a, 0);
  return {
    first: merged[0]?.[0],
    last: merged.at(-1)?.[1],
    duration,
    percent: (100 * duration) / (end - start),
  };
}
function message(s: State, id: string, text: string, key: string, mail = true) {
  if (s.notices.some((n) => n.user === id && n.key === key)) return;
  notify(s, id, text, { key });
  if (mail && s.users[id]?.email && !s.users[id].pending && !s.users[id].local)
    (s.jobs ??= []).push({
      id: randomUUID(),
      user: id,
      attendanceMail: text,
      attendanceKey: key,
      next: Date.now(),
      tries: 0,
      status: "pending",
    });
}
export function update(
  s: State,
  m: Meeting,
  id: string,
  actor: string,
  reason: string,
  patch: Partial<RecordRow>,
  trial = false,
) {
  const old = m.records[id],
    now = new Date().toISOString();
  const row = { ...old, ...patch, actor, at: now };
  const show = (r: RecordRow) =>
    [r.status, r.request?.decision, r.notes, r.percent].join(" · ");
  row.history = [
    ...(old.history ?? []),
    { actor, at: now, before: show(old), after: show(row), reason },
  ];
  (ledger(s).attendance[m.id + "/" + id] ??= []).push({
    actor,
    until: now,
    value: old.status,
  });
  m.records[id] = row;
  audit(
    s,
    actor,
    id,
    m.title + " · " + old.status + " → " + row.status + " · " + reason,
    "attendance",
  );
  const key = "freq/" + m.id + "/" + id + "/" + row.history.length;
  const label = row.status === "Ausente" ? "Falta injustificada" : row.status;
  const { warning, term } = s.rules ?? defaults;
  const n = stats(s.meetings, id, false).absent;
  const crossing =
    row.status === "Ausente" && old.status !== "Ausente" && n >= warning;
  if (
    row.status !== old.status ||
    row.request?.decision !== old.request?.decision
  )
    message(
      s,
      id,
      m.title +
        " · " +
        label +
        (row.request ? " · " + row.request.decision : ""),
      key,
      !trial && !!m.end && !(crossing && n === warning),
    );
  if (
    row.status === "Justificativa em análise" &&
    row.request?.decision === "Enviada"
  )
    for (const p of Object.values(s.users))
      if (canRecordAttendance(p))
        message(
          s,
          p.id,
          "Justificativa para análise · " + m.title,
          key + "/" + id,
          false,
        );
  if (!crossing || trial) return;
  if (n === warning) {
    const jobs = (s.jobs ??= []);
    const prior = jobs.find((j) => j.absenceWarning && j.user === id);
    if (!prior)
      jobs.push({
        id: randomUUID(),
        user: id,
        absenceWarning: true,
        next: Date.now(),
        tries: 0,
        status: "pending",
      });
    else if (prior.status === "failed")
      Object.assign(prior, { status: "pending", next: Date.now(), tries: 0 });
  }
  if (n === warning || n >= term)
    message(
      s,
      id,
      n + " faltas injustificadas. Consulte sua frequência.",
      "freq/limite/" + n,
      false,
    );
  if (m.end && n >= term)
    for (const p of Object.values(s.users))
      if (canRecordAttendance(p) && p.status === "ACTIVE")
        message(
          s,
          p.id,
          (n === term
            ? "Revisar primeiro termo"
            : "Avaliar medidas adicionais") +
            " · " +
            s.users[id].name +
            " · " +
            n +
            " faltas",
          "freq/termo/" + id + "/" + n,
        );
}
export function applySample(s: State, m: Meeting, data: Sample, now: number) {
  check(
    !m.cancelled &&
      m.monitor &&
      data.end > data.start &&
      data.end <= now &&
      data.participants.length,
  );
  check(
    !s.meetings.some(
      (x) => x.id !== m.id && x.sample?.conference === data.conference,
    ),
    "Conferência já associada",
  );
  check(
    !m.sample || m.sample.conference === data.conference,
    "Conferência divergente",
  );
  const groups = new Map<string, [number, number][]>();
  let unknown = 0;
  m.resolved = {};
  for (const p of data.participants) {
    check(
      p.intervals.length &&
        consolidate(p.intervals, data.start, data.end).duration > 0,
    );
    const id =
      (m.matches && Object.hasOwn(m.matches, p.key)
        ? m.matches[p.key]
        : undefined) ??
      (p.user &&
        (Object.values(s.users).find((u) => u.googleId === p.user)?.id ??
          s.meetLinks?.[p.user]));
    if (m.googleEvent && id && id !== "external" && id !== "root" && !Object.hasOwn(m.records, id)) {
      const person = s.users[id];
      if (person && eligible(person, m.date))
        m.records[id] = { actor: "Meet", name: person.name, teams: person.teams, optionalInvite: true,
          at: new Date(now).toISOString(), status: "Pendente", notes: "", reason: "" };
    }
    if (id && Object.hasOwn(m.records, id)) m.resolved[p.key] = id;
    if (id === "external") continue;
    if (!id || !Object.hasOwn(m.records, id)) {
      unknown++;
      continue;
    }
    groups.set(id, [...(groups.get(id) ?? []), ...p.intervals]);
  }
  if (JSON.stringify(m.sample) !== JSON.stringify(data) || !m.stableSince)
    m.stableSince = now;
  m.original ??= data;
  m.sample = data;
  const stable = now - m.stableSince >= 3600000 && now - data.end >= 86400000;
  let pending = 0;
  for (const [id, row] of Object.entries(m.records)) {
    if (
      row.source === "Manual" ||
      row.request ||
      row.status === "Não convocado"
    )
      continue;
    const u = s.users[id];
    const span = consolidate(groups.get(id) ?? [], data.start, data.end);
    const status =
      !u || !eligible(u, m.date) || (!u.since && !span.duration)
        ? "Pendente"
        : span.duration
          ? span.percent >= (m.minimum ?? 75)
            ? "Presente"
            : "Presença parcial"
          : m.optional || row.optionalInvite
            ? "Não convocado"
            : unknown || !stable || !u.googleId
              ? "Pendente"
              : "Ausente";
    if (status === "Pendente") pending++;
    if (
      row.status !== status ||
      row.duration !== span.duration ||
      row.first !== span.first ||
      row.last !== span.last ||
      row.percent !== span.percent
    )
      update(s, m, id, "Meet", "Sessões do Google Meet", {
        ...span,
        status,
        source: "Meet",
      });
  }
  m.sync = unknown
    ? unknown + " participante(s) para verificar"
    : pending
      ? pending + " pendência(s)"
      : "Processada";
  m.next =
    now + (stable ? 86400000 : now - data.end < 300000 ? 120000 : 3600000);
  m.attempts = 0;
  refreshScores(s, now);
}
