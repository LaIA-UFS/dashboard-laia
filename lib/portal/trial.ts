import { pressure } from "./capacity.ts";
import { randomUUID, createHash } from "node:crypto";
import { transact } from "./store.ts";
import { current, check } from "./accounts.ts";
import { president, profiles } from "./previews.ts";
import type { State } from "./model.ts";
export function trialScope(real: State, sid: string) {
  const owner = current(real, sid);
  check(owner.role === "EXECUTIVE");
  return createHash("sha256").update(owner.id).digest("hex");
}
export async function switchTrial(
  real: State,
  sid: string,
  role: string,
  previous?: string,
) {
  const scope = trialScope(real, sid);
  if(role!=="EXIT")check(pressure(real)<95,"Simulações suspensas para preservar a cota do banco.");
  const options = profiles(Object.values(real.users));
  const choice = options.find((o) => o.value === role);
  const specific = !["DIRECTOR", "MEMBER", "EXIT"].includes(role);
  if (specific) check(president(current(real, sid)) && choice);
  const key = randomUUID();
  return transact((s) => {
    for (const [id, session] of Object.entries(s.sessions))
      if (id === previous || session.expires <= Date.now())
        delete s.sessions[id];
    if (role === "EXIT") return undefined;
    const team = "Ensino";
    if (!s.teams.length) {
      s.teams = [team];
      for (const level of ["DIRECTOR", "MEMBER"] as const) {
        const id = randomUUID(),
          director = level === "DIRECTOR";
        s.users[id] = {
          id,
          role: level,
          teams: [team],
          name: director ? "Diretor Teste" : "Membro Teste",
          position: director ? "Diretor" : "Membro Efetivo",
          pending: false,
          status: "ACTIVE",
          duty: "",
          since: "",
        };
      }
      s.projects = [
        {
          id: randomUUID(),
          name: "Projeto de teste",
          active: true,
          participants: Object.keys(s.users).filter((k) => k !== "root"),
        },
      ];
    }
    const teamName = choice?.team ?? team;
    const position = choice?.position ?? "Diretor";
    const level = choice?.role ?? "DIRECTOR";
    let user = Object.values(s.users).find(
      (u) =>
        u.id !== "root" &&
        u.role === level &&
        u.position === position &&
        u.teams[0] === teamName,
    );
    if (!user) {
      const id = randomUUID();
      user = s.users[id] = {
        id,
        role: level,
        teams: [teamName],
        position,
        name: (choice?.label ?? "Diretor") + " · Teste",
        pending: false,
        status: "ACTIVE",
        duty: "",
        since: "",
      };
      s.projects[0]?.participants?.push(id);
    }
    s.teams = [...new Set([...s.teams, ...options.map((x) => x.team)])];
    s.sessions[key] = {
      user: user.id,
      expires: real.sessions[sid].expires,
      preview: role,
    };
    return key;
  }, scope);
}

export function previewSession(
  real: State,
  sid: string,
  isolated: State,
  key: string,
) {
  const actor = current(real, sid);
  const user = current(isolated, key);
  check(actor.role === "EXECUTIVE" && user.id !== "root");
  const role = isolated.sessions[key].preview ?? user.role;
  if (role === "MEMBER" || role === "DIRECTOR") {
    check(user.role === role);
    return {
      label: role === "MEMBER" ? "Membro comum" : "Diretor de Ensino",
      due: false,
    };
  }
  const option = profiles(Object.values(real.users)).find(
    (x) => x.value === role,
  );
  check(
    president(actor) &&
      option &&
      option.role === user.role &&
      option.position === user.position &&
      user.teams[0] === option.team,
  );
  return { label: option.label, due: role === "DUE" };
}
