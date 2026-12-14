import { test } from "node:test";
import assert from "node:assert/strict";
import { readState, transact } from "../lib/portal/store.ts";
import { switchTrial, trialScope } from "../lib/portal/trial.ts";
import { current } from "../lib/portal/accounts.ts";
import { projectView } from "../lib/portal/access.ts";
import { mutate } from "../lib/portal/actions.ts";
for (const k of Object.keys(process.env))
  if (/^(UPSTASH|KV_|VERCEL)/.test(k)) delete process.env[k];
process.env.LAIA_DB_PATH = ":memory:";
test("perfis de teste isolados da diretoria real e da fila de e-mails", async () => {
  await transact((s) => {
    s.sessions.admin = {
      user: "root",
      verified: true,
      expires: Date.now() + 300000,
    };
  });
  const real = await readState(),
    scope = trialScope(real, "admin");
  await assert.rejects(switchTrial(real, "admin", "EXECUTIVE"));
  const d = await switchTrial(real, "admin", "DIRECTOR");
  let s = await readState(scope);
  assert.equal(current(s, d).role, "DIRECTOR");
  assert.throws(() => trialScope(s, d));
  const m = Object.values(s.users).find((p) => p.role === "MEMBER");
  const task = {
    action: "task",
    title: "Teste",
    team: m.teams[0],
    people: [m.id],
    description: "Teste",
    project: "",
    due: "",
    priority: "Alta",
    links: [],
  };
  await assert.rejects(mutate(d, task));
  await mutate(d, task, [], scope);
  const sid = await switchTrial(real, "admin", "MEMBER", d);
  s = await readState(scope);
  assert.throws(() => current(s, d));
  assert.equal(projectView(s, current(s, sid), "tarefas").tasks.length, 1);
  assert.throws(() => projectView(s, current(s, sid), "gestao"));
  await assert.rejects(mutate(sid, task, [], scope));
  assert.equal(s.jobs?.length || 0, 0);
  await switchTrial(real, "admin", "EXIT", sid);
  assert.deepEqual(await readState(), real);
  assert.throws(() => current(s, "admin"));
});
