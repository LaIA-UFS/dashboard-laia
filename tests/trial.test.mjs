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
    s.sessions.admin = { user: "root", expires: Date.now() + 300000 };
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

test("somente a presidência pode escolher perfis específicos e simular pendência", async () => {
  const { previewSession } = await import("../lib/portal/trial.ts");
  const { profiles, showAttendance, showBlog } =
    await import("../lib/portal/previews.ts");
  const real = await readState();
  const make = (id, position, role, team) => {
    real.users[id] = { ...real.users.root, id, position, role, teams: [team] };
    real.sessions[id] = { user: id, expires: Date.now() + 300000 };
  };
  make("owner", "Presidente", "EXECUTIVE", "Exec");
  make("vice", "Vice-presidente", "EXECUTIVE", "Exec");
  make("mkt", "Diretor", "DIRECTOR", "Marketing");
  make("dho", "Diretor", "DIRECTOR", "DHO");
  const scope = trialScope(real, "owner");
  const options = profiles(Object.values(real.users));
  for (const role of ["DUE", "DIRECTOR:Marketing", "OFFICE:Presidente"]) {
    await assert.rejects(switchTrial(real, "vice", role));
    await assert.rejects(switchTrial(real, "mkt", role));
  }
  await assert.rejects(switchTrial(real, "owner", "DIRECTOR:Inventado"));
  for (const { value, label } of options) {
    const sid = await switchTrial(real, "owner", value);
    const state = await readState(scope);
    const preview = previewSession(real, "owner", state, sid);
    assert.equal(preview.label, label);
    assert.equal(preview.due, value === "DUE");
    const user = { ...current(state, sid), trial: true };
    assert.notEqual(user.id, "root");
    assert.equal(user.email, undefined);
    assert.equal(state.finance, undefined);
    if (value === "DIRECTOR:DHO") assert.equal(showAttendance(user), true);
    if (value === "DIRECTOR:Marketing") assert.equal(showBlog(user), true);
    if (value === "DUE") {
      real.users.owner.position = "Vice-presidente";
      assert.throws(() => previewSession(real, "owner", state, sid));
      real.users.owner.position = "Presidente";
    }
    await switchTrial(real, "owner", "EXIT", sid);
    const ended = await readState(scope);
    assert.throws(() => current(ended, sid));
  }
});
