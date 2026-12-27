import { check } from "./accounts.ts";
import type { State } from "./model.ts";

export function meetLink(value: string) {
  const match =
    /^https:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})\/?(?:[?#].*)?$/i.exec(
      value.trim(),
    );
  return match ? "https://meet.google.com/" + match[1].toLowerCase() : "";
}

// Apenas compromissos antigos criados no portal possuem eventId.
export function cancelLegacyCall(s: State, id: string) {
  const old = s.meetings.find(m => m.eventId === id);
  if (!old) return;
  check(!old.googleEvent && !old.sample &&
    !Object.values(old.records).some(r => r.history?.length || r.request || r.source === "Manual"),
    "A reunião já tem registros. Revise a chamada em Frequência.");
  old.cancelled = true;
  delete old.lease;
}
