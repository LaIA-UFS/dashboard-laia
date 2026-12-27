import { existingMeeting } from "./meeting-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { transact, readState } from "../lib/portal/store.ts";
import { mutate } from "../lib/portal/actions.ts";
import { current, Problem } from "../lib/portal/accounts.ts";
import { projectView } from "../lib/portal/access.ts";
import { dispatch } from "../lib/portal/dispatch.ts";
import { stats } from "../lib/portal/model.ts";
for (const k of Object.keys(process.env))
  if (/^(KV_|UPSTASH_|VERCEL)/.test(k)) delete process.env[k];
Object.assign(process.env, {
  LAIA_DB_PATH: ":memory:",
  APP_URL: "http://localhost:3000",
  GOOGLE_CLIENT_ID: "test",
  GOOGLE_CLIENT_SECRET: "test",
  GOOGLE_REFRESH_TOKEN: "test",
});
const [dho, other, person] = Array.from({ length: 3 }, () => randomUUID());
await transact((s) => {
  s.teams = ["DHO", "Ensino"];
  for (const id of ["root", dho, other, person]) {
    if (id !== "root")
      s.users[id] = {
        ...s.users.root,
        id,
        name: "Pessoa",
        email: id + "@example.invalid",
        position: id === person ? "Membro" : "Diretor",
        role: id === person ? "MEMBER" : "DIRECTOR",
        teams: [id === other ? "Ensino" : "DHO"],
      };
    s.sessions[id] = { user: id, expires: Date.now() + 600000 };
  }
});
const meeting = {
  action: "meeting",
  kind: "Seleção",
  title: "Reunião",
  team: "",
  description: "",
  notes: "",
  people: [person],
  date: "2024-01-01",
  time: "18:00",
};
const record = (id, status = "Ausente") => ({
  action: "attendance",
  id,
  status,
  person,
  reason: "",
  notes: "",
});
test("Direção de DHO registra faltas manualmente, sem contar justificativas", async (t) => {
  const emails = [];
  t.mock.method(globalThis, "fetch", async (url, opt) => {
    if (String(url) === "https://oauth2.googleapis.com/token")
      return Response.json({ access_token: "test" });
    assert.equal(
      String(url),
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    );
    emails.push(
      Buffer.from(JSON.parse(opt.body).raw, "base64url")
        .toString()
        .replace(/=\r?\n/g, "")
        .replace(/=([0-9A-F]{2})/g, (_, x) =>
          String.fromCharCode(parseInt(x, 16)),
        ),
    );
    return Response.json({ id: "test" });
  });
  await existingMeeting({ ...meeting, date: "2099-01-01" });
  const s = await readState(),
    future = s.meetings[0].id;
  assert.equal(s.meetings[0].records[person].status, "Pendente");
  assert.equal(projectView(s, current(s, dho), "frequencia").people.length, 3);
  assert.throws(() => projectView(s, current(s, dho), "gestao"), Problem);
  await assert.rejects(mutate(dho, record(future)), Problem);
  for (const who of ["root", other, person]) {
    assert.throws(() => projectView(s, current(s, who), "frequencia"), Problem);
    await assert.rejects(mutate(who, meeting), Problem);
    await assert.rejects(mutate(who, record(future, "Presente")), Problem);
  }
  await assert.rejects(mutate("root", { action: "policy", count: true }), Problem);
  const ids = [];
  for (let n = 1; n <= 5; n++) {
    await existingMeeting({ ...meeting, date: "2024-01-0" + n });
    ids.push((await readState()).meetings[0].id);
  }
  for (const who of ["root", other, person])
    await assert.rejects(mutate(who, record(ids[0])), Problem);
  await mutate(dho, record(ids[0]));
  await mutate(dho, record(ids[1]));
  await mutate(dho, record(ids[2], "Falta justificada"));
  await dispatch();
  assert.equal(emails.length, 0);
  await Promise.all([
    mutate(dho, record(ids[2])),
    mutate(dho, record(ids[2])),
  ]);
  assert.equal(
    (await readState()).jobs.filter((j) => j.absenceWarning).length,
    1,
  );
  await mutate(dho, record(ids[2], "Presente"));
  await dispatch();
  assert.equal(emails.length, 0);
  await mutate(dho, record(ids[2]));
  await Promise.all([dispatch(), dispatch()]);
  assert.equal(emails.length, 1);
  assert.ok(emails[0].includes(person + "@example.invalid"));
  for (const phrase of [
    "3 faltas injustificadas",
    "5 faltas injustificadas",
    "primeiro termo de alerta indisciplinar",
    "medidas mais graves",
  ])
    assert.ok(emails[0].includes(phrase), phrase);
  for (const id of ids.slice(2)) await mutate(dho, record(id));
  await dispatch();
  assert.equal(emails.length, 1);
  const final = await readState();
  assert.equal(stats(final.meetings, person, true).absent, 5);
  assert.equal(
    projectView(final, current(final, dho), "frequencia").absenceWarnings[
      person
    ],
    "sent",
  );
});

test("Alteração manual em Meet dispensa motivo e mantém auditoria", async () => {
  await existingMeeting({
    ...meeting,
    link: "https://meet.google.com/abc-defg-hij",
    end: "2024-01-01T19:00",
  });
  const id = (await readState()).meetings[0].id;
  for (const status of ["Presente", "Ausente"]) {
    await mutate(dho, { action: "attendance", id, status, person, notes: "" });
  }
  const row = (await readState()).meetings[0].records[person];
  assert.equal(row.status, "Ausente");
  assert.equal(row.history.length, 2);
  assert.ok(row.history[1].actor);
});
