import { randomUUID } from "node:crypto";
import { identity, check } from "./accounts.ts";
import {
  canManage,
  today,
  overdue,
  type State,
  type User,
  type Task,
  type View,
  type Notice,
} from "./model.ts";

export function visible(user: User, t: Task) {
  return canManage(user, t) || t.people.includes(user.id);
}
export function notify(
  s: State,
  user: string,
  text: string,
  resource: Partial<Pick<Notice, "task" | "message" | "key">>,
) {
  if (
    resource.key &&
    s.notices.some((n) => n.key === resource.key && n.user === user)
  )
    return;
  const id = randomUUID();
  s.notices.unshift({
    id,
    user,
    text,
    at: new Date().toISOString(),
    read: false,
    ...resource,
  });
  for (const p of s.subscriptions ?? [])
    if (p.user === user && s.sessions[p.sid]?.expires > Date.now())
      (s.jobs ??= []).push({
        id: randomUUID(),
        user,
        notice: id,
        endpoint: p.endpoint,
        next: Date.now(),
        status: "pending",
        tries: 0,
      });
}
export function reminders(s: State, user: User) {
  const now = today();
  for (const t of s.tasks) {
    if (!t.due || t.stage === "Concluída" || !t.people.includes(user.id))
      continue;
    const days = (Date.parse(t.due) - Date.parse(now)) / 86400000;
    if (days > 1) continue;
    const kind = overdue(t) ? "Prazo vencido" : "Prazo próximo";
    notify(s, user.id, kind + " · " + t.title, {
      task: t.id,
      key: [t.id, t.due + (t.time || ""), kind].join("/"),
    });
  }
}
export function canOpen(s: State, user: User, id: string) {
  const task = s.tasks.find((t) => t.files.some((f) => f.id === id));
  const message = s.messages.find((m) => m.files.some((f) => f.id === id));
  check(
    (task && visible(user, task)) ||
      (message &&
        (user.role === "EXECUTIVE" ||
          Object.hasOwn(message.recipients, user.id))),
  );
  return (task ?? message)!.files.find((f) => f.id === id)!;
}
export function projectView(s: State, user: User, section: string): View {
  const admin = user.role === "EXECUTIVE",
    member = user.role === "MEMBER";
  const manage = section === "gestao";
  check(
    [
      "tarefas",
      "mensagens",
      "notificacoes",
      "gestao",
      "frequencia",
      "contador",
    ].includes(section),
  );
  check(admin || (!manage && section !== "frequencia"));
  const tasks = s.tasks.filter((t) => visible(user, t));
  const ids = new Set(tasks.map((t) => t.id));
  const approvals = admin
    ? (s.claims ?? []).flatMap((c) => {
        const person = s.users[c.user];
        if (
          !c.verified ||
          c.reset ||
          c.expires <= Date.now() ||
          !person ||
          person.status !== "ACTIVE" ||
          person.local ||
          person.detached ||
          person.email ||
          person.id === "root"
        )
          return [];
        return [
          {
            id: c.id,
            name: person.name,
            email: c.email,
            position: person.position,
            read: !!c.readBy?.includes(user.id),
          },
        ];
      })
    : [];
  const notices = s.notices.filter(
    (n) =>
      n.user === user.id &&
      (!n.task || ids.has(n.task)) &&
      (!n.message ||
        s.messages.some(
          (m) =>
            m.id === n.message &&
            (admin || Object.hasOwn(m.recipients, user.id)),
        )),
  );
  const showTasks = manage || section === "tarefas";
  const people =
    section === "contador" ||
    section === "notificacoes" ||
    member ||
    (!admin && !showTasks)
      ? []
      : Object.values(s.users)
          .filter(
            (u) =>
              u.id !== "root" &&
              (admin || u.teams.some((t) => user.teams.includes(t))),
          )
          .map((u) =>
            admin
              ? identity(u)
              : {
                  ...identity(u),
                  since: "",
                  duty: "",
                  pending: false,
                  teams: u.teams.filter((t) => user.teams.includes(t)),
                },
          );
  const messages =
    manage || section === "mensagens"
      ? s.messages
          .filter((m) => admin || Object.hasOwn(m.recipients, user.id))
          .map((m) =>
            admin
              ? m
              : { ...m, recipients: { [user.id]: m.recipients[user.id] } },
          )
      : [];
  const names = new Set([
    user.id,
    ...people.map((p) => p.id),
    ...messages.map((m) => m.sender),
  ]);
  if (showTasks)
    for (const t of tasks)
      for (const id of [...t.people, ...t.history.map((h) => h.actor)])
        names.add(id);
  if (admin) names.add("root");
  return {
    approvals: admin && section === "notificacoes" ? approvals : undefined,
    me: identity(user),
    people,
    names: Object.fromEntries([...names].map((id) => [id, s.users[id].name])),
    teams: admin
      ? s.teams
      : member
        ? [...new Set(tasks.map((t) => t.team).filter(Boolean))]
        : user.teams,
    projects: showTasks
      ? s.projects.filter(
          (p) => !member || tasks.some((t) => t.project === p.id),
        )
      : [],
    tasks: showTasks
      ? manage
        ? tasks
        : tasks.map((t) => ({ ...t, previousPeople: undefined }))
      : [],
    messages,
    notices: section === "notificacoes" ? notices : [],
    unread:
      notices.filter((n) => !n.read).length +
      approvals.filter((c) => !c.read).length,
    meetings: admin && (manage || section === "frequencia") ? s.meetings : [],
    countExcused: admin && s.countExcused,
    audit: admin && manage ? s.audit : [],
  };
}
