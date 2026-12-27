import {
  canRecordAttendance,
  overdue,
  today,
  type CalendarEvent as Entry,
  type State,
  type User,
} from "./model.ts";
const base = {
  creator: "",
  description: "",
  team: "",
  project: "",
  place: "",
  link: "",
  notes: "",
  groups: [],
  all: false,
  advance: 0,
  files: [],
};
export function involved(e: Entry, u: User) {
  return (
    u.id !== "root" &&
    !u.local &&
    !u.detached &&
    u.status === "ACTIVE" &&
    (e.all ||
      e.people.includes(u.id) ||
      e.groups.some((g) => u.teams.includes(g)))
  );
}
export function manages(u: User, e: Entry) {
  return (
    !e.source &&
    (u.role === "EXECUTIVE" ||
      (u.role === "DIRECTOR" &&
        u.teams.includes(e.team) &&
        !e.all &&
        e.groups.every((g) => u.teams.includes(g))))
  );
}
export function calendar(s: State, u: User): Entry[] {
  const entries = (s.events || [])
    .filter((e) => manages(u, e) || involved(e, u) || u.role === "EXECUTIVE")
    .map((e) => manages(u, e) ? { ...e } : {
      ...e, people: e.people.filter((id) => id === u.id),
      groups: e.groups.filter((team) => u.teams.includes(team)), notes: "",
    });
  for (const m of s.meetings)
    if (!m.eventId && !m.cancelled && (canRecordAttendance(u) || Object.hasOwn(m.records, u.id))) {
      const start = m.date + "T" + m.time;
      entries.push({
        ...base,
        id: m.id,
        title: m.title,
        description: m.description,
        kind: "Reunião",
        team: m.team,
        start,
        end: m.end || start, link:m.link||"", project:m.project||"",
        source: "meeting",
        stage: m.sample ? "Realizada" : undefined,
        people: !canRecordAttendance(u) ? [u.id] : Object.keys(m.records),
      });
    }
  for (const t of s.tasks)
    if (
      !t.archived && !t.cancelled && t.due &&
      (u.role === "EXECUTIVE" ||
        (u.role === "DIRECTOR" && u.teams.includes(t.team)) ||
        t.people.includes(u.id))
    ) {
      const start = t.due + "T" + (t.time || "23:59");
      entries.push({
        ...base,
        id: t.id,
        title: t.title,
        description: t.description,
        kind: "Entrega",
        team: t.team,
        project: t.project,
        start,
        end: start,
        people: t.people,
        source: "task",
        creator: t.creator,
        advance: t.advance || 0,
        stage: overdue(t) ? "Atrasada" : t.stage,
        files: t.files,
      });
    }
  for (const p of s.projects)
    if (
      p.active &&
      (p.start || p.end) &&
      (u.role !== "MEMBER" || p.participants?.includes(u.id))
    ) {
      const people = p.participants || [];
      entries.push({
        ...base,
        id: p.id,
        title: p.name,
        kind: "Projeto",
        start: (p.start || p.end) + "T00:00",
        end: (p.end || p.start) + "T23:59",
        source: "project",
        project: p.id,
        people,
        stage: p.stage,
      });
    }
  return entries.sort((a, b) => a.start.localeCompare(b.start));
}
export function scheduled(s: State, u: User, now = today()) {
  return calendar(s, u).flatMap((e) => {
    if (!involved(e, u) || e.source === "project" || e.stage === "Concluída")
      return [];
    const day = e.start.slice(0, 10),
      days = (Date.parse(day) - Date.parse(now)) / 86400000;
    if (days !== 0 && days !== e.advance) return [];
    return [
      {
        e,
        key: [e.id, day, now].join("/"),
        when: days ? "em " + days + (days === 1 ? " dia" : " dias") : "hoje",
      },
    ];
  });
}
export function reminderMail(s: State, u: User, key: string) {
  const item = scheduled(s, u).find((x) => x.key === key);
  if (!item) return;
  const { e, when } = item,
    task = e.source === "task",
    project = s.projects.find((p) => p.id === e.project)?.name;
  const format = (v: string) =>
    v.slice(0, 10).split("-").reverse().join("/") + " às " + v.slice(11, 16);
  return {
    subject:
      "[LaIAMAP] " +
      (task ? "Entrega " : "Compromisso ") +
      when +
      " — " +
      e.title,
    body: [
      "Olá, " + u.name + "!",
      task
        ? "Sua tarefa vence " + when + "."
        : "Você tem um compromisso " + when + ".",
      e.kind + " · " + e.title,
      "Diretoria: " + (e.team || "Executiva"),
      project && "Projeto: " + project,
      (task ? "Prazo de entrega: " : "Início: ") +
        format(e.start) +
        " (Maceió)",
      e.end !== e.start && "Término: " + format(e.end),
      e.place && "Local: " + e.place,
    ]
      .filter(Boolean)
      .join("\n\n"),
    button: task ? "Abrir tarefa" : "Ver compromisso",
    path: (task ? "/tarefas" : "/calendario") + "?id=" + e.id,
  };
}
