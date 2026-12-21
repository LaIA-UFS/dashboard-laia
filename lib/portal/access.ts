import { calendar, scheduled } from "./calendar.ts";
import { randomUUID } from "node:crypto";
import { identity, check } from "./accounts.ts";
import {
  canManage,
  canRecordAttendance,
  canReceiveNotice,
  attendance,
  overdue,
  type State,
  type User,
  type Task,
  type View,
  type Notice,
  type Message,
} from "./model.ts";

export function participates(user: User, message: Message) {
  return (
    message.sender === user.id || Object.hasOwn(message.recipients, user.id)
  );
}
export function visible(user: User, t: Task) {
  return !t.archived && (canManage(user, t) || t.people.includes(user.id));
}
export function notify(
  s: State,
  user: string,
  text: string,
  resource: Partial<Pick<Notice, "event" | "task" | "message" | "key">>,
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
  for (const { e, key, when } of scheduled(s, user)) {
    if (s.notices.some((n) => n.user === user.id && n.key === key)) continue;
    notify(s, user.id, e.kind + " " + when + " · " + e.title, {
      key,
      ...(e.source === "task" ? { task: e.id } : { event: e.id }),
    });
    if (
      (user.email || user.contact) &&
      !s.jobs?.some((j) => j.reminder === key && j.user === user.id)
    )
      (s.jobs ??= []).push({
        id: randomUUID(),
        user: user.id,
        reminder: key,
        next: Date.now(),
        tries: 0,
        status: "pending",
      });
  }
  for (const t of s.tasks) {
    if (
      t.cancelled ||
      !t.due ||
      t.stage === "Concluída" ||
      !t.people.includes(user.id)
    )
      continue;

    if (!overdue(t)) continue;
    const kind = "Prazo vencido";
    notify(s, user.id, kind + " · " + t.title, {
      task: t.id,
      key: [t.id, t.due + (t.time || ""), kind].join("/"),
    });
  }
}
export function canOpen(s: State, user: User, id: string) {
  for (const m of s.meetings)
    for (const [person, row] of Object.entries(m.records)) {
      const doc = row.request?.files.find((f) => f.id === id);
      if (doc) {
        check(person === user.id || canRecordAttendance(user));
        return doc;
      }
    }
  const task = s.tasks.find((t) => t.files.some((f) => f.id === id));
  const event = calendar(s, user).find(
    (e) => !e.source && e.files.some((f) => f.id === id),
  );
  if (event) return event.files.find((f) => f.id === id)!;
  const message = s.messages.find((m) => m.files.some((f) => f.id === id));
  check(
    (task && visible(user, task)) || (message && participates(user, message)),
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
      "individual",
      "contador",
      "calendario",
    ].includes(section),
  );
  const authorized = canRecordAttendance(user);
  check(section !== "individual" || user.id !== "root");
  const frequency = section === "frequencia";
  check(frequency ? authorized : admin || !manage);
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
  const agenda = section === "calendario",
    events =
      agenda || s.notices.some((n) => n.user === user.id && n.event)
        ? calendar(s, user)
        : [];
  const notices = s.notices.filter(
    (n) =>
      n.user === user.id && canReceiveNotice(user, n.key) &&
      (!n.event || events.some((e) => e.id === n.event)) &&
      (!n.task || ids.has(n.task)) &&
      (!n.message ||
        s.messages.some((m) => m.id === n.message && participates(user, m))),
  );
  const showTasks = manage || section === "tarefas" || agenda;
  const people =
    section === "contador" ||
    section === "notificacoes" ||
    member ||
    (!admin && !showTasks && !frequency)
      ? []
      : Object.values(s.users)
          .filter(
            (u) =>
              u.id !== "root" &&
              (admin ||
                frequency ||
                u.teams.some((t) => user.teams.includes(t))),
          )
          .map((u) =>
            admin
              ? identity(u)
              : {
                  ...identity(u),
                  since: "",
                  duty: "",
                  pending: false,
                  teams: frequency
                    ? u.teams
                    : u.teams.filter((t) => user.teams.includes(t)),
                },
          );
  const messages =
    manage || section === "mensagens"
      ? s.messages
          .filter((m) => participates(user, m))
          .map((m) =>
            m.sender === user.id
              ? m
              : { ...m, recipients: { [user.id]: m.recipients[user.id] } },
          )
      : [];
  const names = new Set([
    user.id,
    ...people.map((p) => p.id),
    ...messages.map((m) => m.sender),
  ]);
  if (showTasks && !agenda)
    for (const t of tasks)
      for (const id of [...t.people, ...t.history.map((h) => h.actor)])
        names.add(id);
  if (agenda)
    for (const e of events)
      for (const id of [e.creator, ...e.people]) if (s.users[id]) names.add(id);
  if (admin || frequency) names.add("root");
  return {
    approvals: admin && section === "notificacoes" ? approvals : undefined,
    events: agenda ? events : undefined,
    me: identity(user),
    people,
    names: Object.fromEntries([...names].map((id) => [id, s.users[id].name])),
    teams:
      admin || frequency
        ? s.teams
        : member
          ? [...new Set(tasks.map((t) => t.team).filter(Boolean))]
          : user.teams,
    projects:
      showTasks || frequency
        ? s.projects
            .filter(
              (p) =>
                !member ||
                tasks.some((t) => t.project === p.id) ||
                events.some((e) => e.project === p.id),
            )
            .map(({ id, name, active, participants }) => ({
              id,
              name,
              active,
              participants:
                !member && section === "tarefas"
                  ? participants?.filter((k) =>
                      people.some((p) => p.id === k && p.status === "ACTIVE"),
                    )
                  : undefined,
            }))
        : [],
    tasks:
      showTasks && !agenda
        ? manage
          ? tasks
          : tasks.map((t) => ({
              ...t,
              completedBy: undefined,
              previousPeople: undefined,
            }))
        : [],
    messages,
    notices: section === "notificacoes" ? notices : [],
    unread:
      notices.filter((n) => !n.read).length +
      approvals.filter((c) => !c.read).length,
    rules: frequency ? s.rules : undefined,
    sheetAccess: frequency ? s.sheetAccess : undefined,
    sheetResult: frequency ? s.sheetResult : undefined,
    meetConnected: frequency ? !!s.meetToken : undefined,
    meetings:
      frequency || (authorized && admin && manage)
        ? s.meetings.map((m) => ({
            ...m,
            original: undefined,
            resolved: undefined,
            sample:
              frequency && m.sample
                ? {
                    ...m.sample,
                    conference: "",
                    participants: m.sample.participants.map((p) => ({
                      ...p,
                      signedIn: !!p.user,
                      user: undefined,
                    })),
                  }
                : undefined,
            matches:
              frequency && m.sample
                ? Object.fromEntries(
                    m.sample.participants.map((p) => [
                      p.key,
                      m.matches?.[p.key] ||
                        m.resolved?.[p.key] ||
                        Object.values(s.users).find(
                          (u) =>
                            p.user && u.googleId === p.user && m.records[u.id],
                        )?.id ||
                        "",
                    ]),
                  )
                : undefined,
          }))
        : section === "individual"
          ? s.meetings.flatMap((m) => {
              const row = m.records[user.id];
              if (!row || m.monitor === false) return [];
              const {
                id,
                title,
                date,
                time,
                end,
                team,
                kind,
                optional,
                cancelled,
                minimum,
              } = m;
              return [
                {
                  id,
                  title,
                  date,
                  time,
                  end,
                  team,
                  kind,
                  optional,
                  cancelled,
                  minimum,
                  description: "",
                  notes: "",
                  sample: m.sample
                    ? {
                        start: m.sample.start,
                        end: m.sample.end,
                        participants: [],
                        conference: "",
                      }
                    : undefined,
                  records: {
                    [user.id]: {
                      ...row,
                      actor: "",
                      history: undefined,
                      notes: "",
                      reason: "",
                    },
                  },
                },
              ];
            })
          : [],
    absenceWarnings: frequency
      ? Object.fromEntries(
          (s.jobs ?? [])
            .filter((j) => j.absenceWarning)
            .map((j) => [j.user, j.status]),
        )
      : undefined,
    countExcused:
      (authorized || section === "individual") && s.countExcused,
    audit:
      admin && manage
        ? s.audit.filter((row) => authorized || (
            row.scope !== "attendance" && row.actor !== "Meet" &&
            !/^(Reunião cadastrada|Vínculo de frequência|Incluir justificadas|Meet institucional|cancelMeeting|reschedule|reprocess|match|\{".*minimum")/.test(row.text) &&
            !attendance.some((status) => row.text.includes(" · " + status + " → "))
          )).map((row) =>
            row.text.startsWith("Mensagem enviada · ")
              ? { ...row, text: "Mensagem enviada" }
              : row,
          )
        : [],
  };
}
