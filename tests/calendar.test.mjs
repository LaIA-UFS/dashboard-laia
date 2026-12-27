import { existingMeeting } from "./meeting-fixture.mjs";
import { asPresident } from "./president.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { syncDirectory, current } from "../lib/portal/accounts.ts";
import { projectView, canOpen, reminders } from "../lib/portal/access.ts";
import { mutate } from "../lib/portal/actions.ts";
import { transact, readState } from "../lib/portal/store.ts";
import { scheduled, reminderMail } from "../lib/portal/calendar.ts";
import { today } from "../lib/portal/model.ts";
for (const k of Object.keys(process.env))
  if (/^(UPSTASH|KV_|VERCEL)/.test(k)) delete process.env[k];
process.env.LAIA_DB_PATH = ":memory:";
const [director, first, other, former, blocked, project] = Array.from(
  { length: 6 },
  () => randomUUID(),
);
const people = [director, first, other, former, blocked].map((notionId, i) => ({
  notionId,
  Status: i === 0 ? "Diretor" : i === 3 ? "Desvinculado" : "Membro Efetivo",
  suspended: i === 4,
  "Nome Completo": "Pessoa " + i,
  "Áreas de atuação": [i === 2 ? "Pesquisa" : "Ensino"],
  contact: i + "@example.org",
}));
await syncDirectory(people, [
  {
    notionId: project,
    "Nome do Projeto": "Projeto",
    "Data de Início": "20/03/2026",
    participants: [first],
  },
]);
await transact((s) => {
  for (const user of ["root", director, first, other]) {
    s.sessions[user] = { user, expires: Date.now() + 600000 };
    s.users[user].pending = false;
    if (user !== "root") s.users[user].email = s.users[user].contact;
  }
});
const view = async (id) => {
  const s = await readState();
  return projectView(s, current(s, id), "calendario");
};
const now = today(),
  next = new Date(Date.parse(now) + 86400000).toISOString().slice(0, 10);
const event = {
  action: "event",
  team: "Ensino",
  title: "Encontro",
  kind: "Evento",
  people: [first],
  all: false,
  groups: [],
  description: "Pauta",
  project,
  place: "Sala",
  link: "",
  notes: "",
  start: now + "T10:00",
  end: now + "T11:00",
  advance: 1,
};
test("vínculo, suspensão e cronograma de projeto são independentes", async () => {
  const s = await readState();
  assert.equal(s.users[former].status, "DETACHED");
  assert.equal(s.users[blocked].status, "SUSPENDED");
  assert.equal((await view(first)).events[0].start, "2026-03-20T00:00");
  assert.equal((await view(other)).events.length, 0);
  assert.ok(!JSON.stringify(await view(director)).includes("@example"));
});
test("agenda valida escopo, intervalo, anexos, reagendamento e exclusão", async () => {
  for (const invalid of [
    { team: "Pesquisa" },
    { people: [other] },
    { all: true },
    { end: event.start },
    { link: "javascript:void(0)" },
  ])
    await assert.rejects(mutate(director, { ...event, ...invalid }));
  await assert.rejects(mutate(first, event));
  await mutate(director, event);
  const item = (await view(first)).events.find((e) => e.kind === "Evento");
  assert.ok(item);
  const id = item.id;
  assert.equal((await view(other)).events.length, 0);
  await assert.rejects(mutate(first, { action: "deleteEvent", id }));
  await transact((s) => {
    reminders(s, s.users[first]);
    reminders(s, s.users[first]);
  });
  let s = await readState();
  const jobs = s.jobs.filter((j) => j.reminder);
  assert.equal(jobs.length, 1);
  assert.ok(
    reminderMail(s, s.users[first], jobs[0].reminder).path.endsWith(id),
  );
  await mutate("root", {
    ...event,
    id,
    start: next + "T10:00",
    end: next + "T11:00",
    people: [other],
    team: "Pesquisa",
  });
  s = await readState();
  assert.equal(reminderMail(s, s.users[first], jobs[0].reminder), undefined);
  assert.equal(scheduled(s, s.users[other]).length, 1);
  await assert.rejects(mutate(director, { action: "deleteEvent", id }));
  await mutate("root", { action: "deleteEvent", id });
  assert.ok(!(await view(other)).events.length);
  assert.throws(() => canOpen(s, s.users[first], randomUUID()));
});
test("prazos seguem o card e as reuniões ocultam notas e presença", async (t) => {
  const president = await asPresident(t);
  const task = {
    action: "task",
    title: "Entrega",
    description: "Detalhe",
    team: "Ensino",
    people: [first],
    project,
    due: now,
    priority: "Alta",
    links: [],
  };
  await mutate("root", task);
  const id = (await view(first)).events.find((e) => e.source === "task").id;
  await mutate("root", {
    ...task,
    id,
    due: next,
    project: "",
    people: [other],
    team: "Pesquisa",
    advance: 1,
  });
  assert.equal(
    (await view(first)).events.filter((e) => e.source === "task").length,
    0,
  );
  assert.equal(
    (await view(other)).events.find((e) => e.id === id).start,
    next + "T23:59",
  );
  await transact((s) => {
    s.tasks[0].stage = "Concluída";
    assert.equal(scheduled(s, s.users[other]).length, 0);
    s.tasks = [];
  });
  assert.ok(!(await view(other)).events.length);
  await existingMeeting({
    action: "meeting",
    title: "Reunião",
    description: "",
    team: "",
    date: now,
    time: "12:00",
    kind: "Geral",
    notes: "internas",
    people: [],
  });
  const m = (await view(first)).events.find((e) => e.source === "meeting");
  assert.ok(m && !m.records && !m.notes);
  assert.deepEqual(m.people, [first]);
});

test("somente a Agenda da Liga agenda, remarca e cancela reuniões importadas", async t => {
  const president = await asPresident(t);
  const {importAgenda, institution} = await import("../lib/portal/google-agenda.ts");
  const link = "https://meet.google.com/abc-defg-hij";
  const start = Date.parse(now + "T10:00:00-03:00");
  const google = {id:"google-1", organizer:{email:institution}, summary:"Reunião da Liga",
    hangoutLink:link, attendees:[{email:"1@example.org"}],
    start:{dateTime:new Date(start).toISOString()}, end:{dateTime:new Date(start+3600000).toISOString()}};
  const sync = events => transact(s => importAgenda(s, events, start, start-1000, start+86400000));
  await sync([google]);
  const before = await readState();
  const m = before.meetings.find(m => m.googleEvent === google.id);
  assert.equal(m.link, link);
  assert.deepEqual(Object.keys(m.records), [first]);
  const meetings = async () => (await view(first)).events.filter(e => e.id === m.id);
  assert.equal((await meetings()).length, 1);
  assert.equal(projectView(before, current(before, president), "frequencia").meetings.find(x => x.id === m.id).time, "10:00");
  for (const command of [
    {action:"meeting"}, {...event, kind:"Reunião"}, {...event, link:link+"?authuser=1"},
    {action:"reschedule",id:m.id}, {action:"cancelMeeting",id:m.id,reason:"Teste"},
  ]) await assert.rejects(mutate(president, command), /Agenda Google/);
  assert.deepEqual((await readState()).meetings, before.meetings);
  assert.deepEqual((await readState()).events, before.events);
  await sync([{...google,end:{dateTime:new Date(start+7200000).toISOString()}}]);
  assert.equal((await meetings())[0].end, now+"T12:00");
  await sync([]);
  assert.equal((await meetings()).length, 0);
  assert.ok((await readState()).meetings.find(x => x.id === m.id).cancelled);
  await sync([google]);
  assert.equal((await meetings()).length, 1);
  assert.equal((await meetings())[0].stage, undefined);
  await sync([]); // Não deixar a convocação reativada na fila do próximo teste.
});

test("fila sem sessões tenta novamente e registra apenas um envio por pessoa", async (t) => {
  const { dispatch } = await import("../lib/portal/dispatch.ts");
  const env = {
    GOOGLE_CLIENT_ID: "test",
    GOOGLE_CLIENT_SECRET: "test",
    GOOGLE_REFRESH_TOKEN: "test",
  };
  Object.assign(process.env, env);
  let tries = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (String(url).includes("oauth2.googleapis.com"))
      return Response.json({ access_token: "local" });
    assert.ok(String(url).includes("gmail.googleapis.com"));
    tries++;
    if (tries === 1) return new Response(null, { status: 503 });
    return Response.json({ id: randomUUID() });
  });
  await transact((s) => {
    s.sessions = {};
    for (const p of Object.values(s.users)) reminders(s, p);
  });
  await Promise.all([dispatch(), dispatch()]);
  const pending = (await readState()).jobs.filter(
    (j) => j.status === "pending",
  );
  assert.equal(pending.length, 1);
  await transact((s) => {
    for (const j of s.jobs) j.next = Date.now();
  });
  await dispatch();
  await transact((s) => {
    for (const p of Object.values(s.users)) reminders(s, p);
  });
  await dispatch();
  const sent = (await readState()).jobs.filter((j) => j.status === "sent");
  assert.equal(sent.length, 3);
  assert.equal(new Set(sent.map((j) => j.user)).size, 3);
  assert.equal(tries, 4);
  assert.ok(sent.every((j) => j.sentAt));
});
