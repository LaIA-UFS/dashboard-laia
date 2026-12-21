import { randomUUID } from "node:crypto";
import { transact } from "../lib/portal/store.ts";

export async function asPresident(t) {
  const id = randomUUID();
  await transact((s) => {
    s.users[id] = { ...s.users.root, id, position: "Presidente" };
    s.sessions[id] = { user: id, expires: Date.now() + 600000 };
  });
  t.after(() => transact((s) => {
    delete s.sessions[id];
    delete s.users[id];
  }));
  return id;
}
