import type { Person, Role } from "./model.ts";
import { canPublishNews, canRecordAttendance } from "./model.ts";

export function president(person: Person) {
  return (
    !person.trial && person.role === "EXECUTIVE" && canRecordAttendance(person)
  );
}

export type Preview = {
  value: string;
  label: string;
  position: string;
  role: Role;
  team: string;
};
export function profiles(people: Person[]): Preview[] {
  const options: Preview[] = [
    {
      value: "MEMBER",
      label: "Membro comum",
      position: "Membro Efetivo",
      role: "MEMBER",
      team: "Ensino",
    },
    {
      value: "DUE",
      label: "Membro com mensalidade em aberto",
      position: "Membro Efetivo",
      role: "MEMBER",
      team: "Ensino",
    },
    {
      value: "ASSOCIATE",
      label: "Associado",
      position: "Associado",
      role: "MEMBER",
      team: "Ensino",
    },
  ];
  const teams = new Set(
    people
      .filter(
        (p) =>
          p.role === "DIRECTOR" &&
          p.position === "Diretor" &&
          p.status === "ACTIVE" &&
          !p.local &&
          p.id !== "root",
      )
      .flatMap((p) => p.teams)
      .filter((t) => t && t !== "Exec"),
  );
  for (const team of [...teams].sort((a, b) => a.localeCompare(b, "pt-BR"))) {
    options.push({
      value: "DIRECTOR:" + team,
      label: "Diretor de " + team,
      position: "Diretor",
      role: "DIRECTOR",
      team,
    });
  }
  if (teams.has("Marketing"))
    options.push({
      value: "MARKETING",
      label: "Membro de Marketing",
      position: "Membro Efetivo",
      role: "MEMBER",
      team: "Marketing",
    });
  for (const position of [
    "Presidente",
    "Vice-presidente",
    "Secretária Geral",
  ]) {
    options.push({
      value: "OFFICE:" + position,
      label: position,
      position,
      role: "EXECUTIVE",
      team: "Exec",
    });
  }
  return options;
}

// Navigation only. Writes must use the actual session and their own authorization.
export function showBlog(user: Person) {
  return canPublishNews({ ...user, trial: false });
}
export function showAttendance(user: Person) {
  return canRecordAttendance({ ...user, trial: false });
}
