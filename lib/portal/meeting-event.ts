import { check } from "./accounts.ts";
import { eligible } from "./attendance.ts";
import { defaults } from "./model.ts";
import type { CalendarEvent as Entry, State } from "./model.ts";
import { involved } from "./calendar.ts";
export function meetLink(value: string) {
  const match =
    /^https:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})\/?(?:[?#].*)?$/i.exec(
      value.trim(),
    );
  return match ? "https://meet.google.com/" + match[1].toLowerCase() : "";
}

// A agenda e a frequência compartilham o identificador, sem duplicar lembretes.
export function linkEvent(
  s: State,
  id: string,
  actor: string,
  now: string,
  e?: Entry,
) {
  const old = s.meetings.find((m) => m.eventId === id);
  const link = e && meetLink(e.link);
  if (!e || !link) {
    if (old) {
      check(
        !old.sample &&
          !Object.values(old.records).some((r) => r.history?.length),
        "A reunião já tem registros. Revise a chamada em Frequência.",
      );
      old.cancelled = true;
      delete old.lease;
    }
    return;
  }
  const date = e.start.slice(0, 10),
    time = e.start.slice(11);
  const people = Object.values(s.users).filter((p) => involved(e, p));
  check(people.length, "Escolha participantes para a chamada.");
  check(
    !s.meetings.some(
      (m) =>
        m !== old &&
        !m.cancelled &&
        m.link === link &&
        m.date === date &&
        m.time === time,
    ),
    "Este Meet já possui uma chamada nesse horário.",
  );
  if (
    old &&
    (old.sample || Object.values(old.records).some((r) => r.history?.length))
  ) {
    check(
      old.link === link &&
        old.date === date &&
        old.time === time &&
        old.end === e.end &&
        Object.keys(old.records).length === people.length &&
        people.every((p) => old.records[p.id]),
      "A chamada já foi processada. Corrija os registros em Frequência.",
    );
    old.title = e.title;
    return;
  }
  const meeting = {
    id,
    eventId: id,
    date,
    time,
    end: e.end,
    link,
    monitor: true,
    project: e.project,
    team: e.team,
    title: e.title,
    description: e.description,
    kind: e.project ? "Projeto" : "Seleção",
    notes: "",
    minimum: (s.rules ?? defaults).minimum,
    sync: "Aguardando coleta",
    records: Object.fromEntries(
      people.map((p) => [
        p.id,
        {
          name: p.name,
          teams: p.teams,
          actor,
          at: now,
          reason: "",
          notes: "",
          status: eligible(p, date)
            ? ("Pendente" as const)
            : ("Não convocado" as const),
        },
      ]),
    ),
  };
  s.meetings = [meeting, ...s.meetings.filter((m) => m !== old)];
}
