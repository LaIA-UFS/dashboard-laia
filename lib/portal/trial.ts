import { randomUUID, createHash } from "node:crypto";
import { transact } from "./store.ts";
import { current, check } from "./accounts.ts";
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
  check(["DIRECTOR", "MEMBER", "EXIT"].includes(role));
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
        { id: randomUUID(), name: "Projeto de teste", active: true, participants: Object.keys(s.users).filter(k => k !== "root") },
      ];
    }
    const user = Object.values(s.users).find((u) => u.role === role);
    check(user && user.id !== "root");
    s.sessions[key] = { user: user.id, expires: real.sessions[sid].expires };
    return key;
  }, scope);
}
