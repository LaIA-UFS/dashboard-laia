import type { Person, State, Task, RecordRow } from "./model.ts";

const DAY = 86400000;
const zone = "-03:00";
export const minimum = 3;
export const dateKey = (at: number) =>
  new Date(at - 3 * 3600000).toISOString().slice(0, 10);
export const midnight = (date: string) => Date.parse(date + "T00:00:00" + zone);
export function deadline(t: Pick<Task, "due" | "time">) {
  return Date.parse(
    t.due + "T" + (t.time ? t.time + ":00" : "23:59:59.999") + zone,
  );
}
type Evidence = Pick<
  Task,
  | "completedBy"
  | "due"
  | "time"
  | "people"
  | "finished"
  | "stage"
  | "submitted"
  | "cancelled"
>;
type Review = { at: string; actor: string; checks: boolean[] };
type Change<T> = { until: string; actor: string; value: T };
export type Ledger = {
  tasks: Record<string, Change<Evidence>[]>;
  attendance: Record<string, Change<RecordRow["status"]>[]>;
  reviews: Record<string, Review[]>;
  daily?: {
    day: string;
    validUntil: number;
    since: Record<string, string>;
    values: Record<string, number | null>;
  };
};
export function ledger(s: State) {
  return (s.performance ??= { tasks: {}, attendance: {}, reviews: {} });
}
export function preserve(s: State, t: Task, actor: string, until: string) {
  const {
    due,
    time,
    people,
    completedBy,
    finished,
    stage,
    submitted,
    cancelled,
  } = t;
  (ledger(s).tasks[t.id] ??= []).push({
    until,
    actor,
    value: {
      due,
      time,
      people,
      completedBy,
      finished,
      stage,
      submitted,
      cancelled,
    },
  });
}
export function eligiblePeople(s: State, viewer: Person) {
  return Object.values(s.users)
    .filter(
      (p) =>
        p.id !== "root" &&
        (p.id === viewer.id ||
          viewer.role === "EXECUTIVE" ||
          (viewer.role === "DIRECTOR" &&
            p.teams.some((team) => viewer.teams.includes(team)))),
    )
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
export function classify(n: number) {
  return n >= 9
    ? "Excelente"
    : n >= 8
      ? "Muito bom"
      : n >= 7
        ? "Bom"
        : n >= 6
          ? "Regular"
          : "Necessita atenção";
}
export function period(now: number, endDay?: string, all = false) {
  const end = endDay ? Math.min(now, midnight(endDay) + DAY - 1) : now;
  return { end, start: all ? 0 : midnight(dateKey(end)) - 89 * DAY };
}
export function evaluate(
  s: State,
  id: string,
  range: ReturnType<typeof period>,
) {
  const { start, end } = range;
  const within = (at: number) => at >= start && at <= end;
  const since = s.users[id]?.since?.replace(
    /^(\d\d)\/(\d\d)\/(\d{4})$/,
    "$3-$2-$1",
  );
  const joined = midnight(since || "");
  const log = s.performance;
  let records = 0;
  const parts = [
    ["Prazos", 35],
    ["Conclusão", 35],
    ["Frequência", 20],
    ["Qualidade", 10],
  ].map(([label, weight]) => ({
    label: String(label),
    weight: Number(weight),
    sum: 0,
    count: 0,
  }));
  function add(i: number, n: number) {
    parts[i].count++;
    parts[i].sum += n;
  }
  for (const t of s.tasks) {
    if (Date.parse(t.created) > end) continue;
    const prior = log?.tasks[t.id]?.find((v) => Date.parse(v.until) > end);
    const row = prior?.value ?? t;
    if (row.cancelled || !(row.completedBy ?? row.people).includes(id))
      continue;
    const due = deadline(row);
    const finished = Date.parse(row.finished ?? "");
    const done = row.stage === "Concluída" && finished <= end;
    let used = false;
    if (within(due)) {
      add(1, Number(done));
      used = true;
    }
    if (done && within(finished)) {
      if (Number.isFinite(due)) {
        add(0, Number(Date.parse(row.submitted || row.finished!) <= due));
        used = true;
      }
      const reviews = log?.reviews[t.id];
      const review = reviews?.findLast(
        (v) => Date.parse(v.at) <= end && Date.parse(v.at) >= finished,
      );
      if (review) {
        add(3, review.checks.filter(Boolean).length / review.checks.length);
        used = true;
      }
    }
    if (used) records++;
  }
  for (const m of s.meetings) {
    if (m.cancelled || m.optional || m.monitor===false) continue;
    const at = Date.parse(m.date + "T" + m.time + ":00" + zone);
    const r = m.records[id];
    if (!r || !within(at) || !(at >= joined)) continue;
    const earlier = log?.attendance[m.id + "/" + id]?.find(
      (v) => Date.parse(v.until) > end,
    );
    const status =
      earlier?.value ?? (Date.parse(r.at) <= end ? r.status : "Pendente");
    if (status === "Presente" || status === "Ausente") {
      add(2, Number(status === "Presente"));
      records++;
    }
  }
  const denominator = parts.reduce((n, p) => n + (p.count ? p.weight : 0), 0);
  const dimensions = parts.map((p) => ({
    ...p,
    share: p.count ? p.weight / denominator : 0,
    value: p.count ? p.sum / p.count : null,
  }));
  const score =
    records < minimum
      ? null
      : Math.min(
          10,
          Math.max(
            0,
            Math.round(
              dimensions.reduce((n, p) => n + (p.value ?? 0) * p.share, 0) *
                100 +
                1e-9,
            ) / 10,
          ),
        );
  return {
    start,
    end,
    records,
    dimensions,
    score,
    label: score === null ? "Dados insuficientes" : classify(score),
  };
}
export function refreshScores(s: State, now = Date.now()) {
  const window = period(now);
  let validUntil = window.start + 90 * DAY;
  for (const t of s.tasks) {
    const due = deadline(t);
    if (!t.cancelled && due > now && due < validUntil) validUntil = due;
  }
  ledger(s).daily = {
    validUntil,
    since: Object.fromEntries(
      Object.values(s.users).map((p) => [p.id, p.since]),
    ),
    day: dateKey(now),
    values: Object.fromEntries(
      Object.keys(s.users)
        .filter((id) => id !== "root")
        .map((id) => [id, evaluate(s, id, window).score]),
    ),
  };
}

// The daily snapshot expires at the next deadline or local midnight.
export function currentScore(s: State, id: string, now = Date.now()) {
  const snapshot = s.performance?.daily;
  if (
    snapshot &&
    now < snapshot.validUntil &&
    snapshot.day === dateKey(now) &&
    snapshot.since[id] === s.users[id]?.since &&
    Object.hasOwn(snapshot.values, id)
  )
    return snapshot.values[id];
  return evaluate(s, id, period(now)).score;
}
