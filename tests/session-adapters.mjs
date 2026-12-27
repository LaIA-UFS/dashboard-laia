export { readState as freshState } from "../lib/portal/store.ts";
export const outbox = [];
export async function deliver(to, _subject, _text, _label, path) {
  outbox.push({to, path});
}
export const jar = new Map();
export async function cookies() {
  return {
    get: name => jar.get(name),
    set(name, value, options) {
      if (options.maxAge === 0) jar.delete(name);
      else jar.set(name, {name, value, options});
    },
  };
}
function unexpected() { throw Error("Operação externa não prevista"); }
export { unexpected as redirect, unexpected as scheduleMeet,
  unexpected as scheduleAgenda, unexpected as resumeAgenda };
