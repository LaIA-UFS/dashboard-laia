// Simula chamadas já existentes sem reintroduzir cadastro manual no portal.
import { randomUUID } from "node:crypto";
import { invitedRow } from "../lib/portal/google-agenda.ts";
import { defaults } from "../lib/portal/model.ts";
import { transact } from "../lib/portal/store.ts";

export async function existingMeeting({ action, people, ...data }) {
  return transact(s => {
    const participants = people.length ? people.map(id => s.users[id]) :
      Object.values(s.users).filter(p => p.id !== "root" && !p.local &&
        !p.detached && p.status === "ACTIVE" &&
        (data.kind === "Geral" || p.teams.includes(data.team)));
    s.meetings.unshift({
      id: randomUUID(), monitor: true, minimum: defaults.minimum, ...data,
      records: Object.fromEntries(participants.map(p =>
        [p.id, invitedRow(p, data.date, Date.now())])),
    });
  });
}
