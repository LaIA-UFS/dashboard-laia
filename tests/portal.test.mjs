import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { hashPassword, ADMIN_EMAIL } from "../lib/auth/credentials.ts";
import {
  syncDirectory,
  current,
  authenticate,
  Problem,
} from "../lib/portal/accounts.ts";
import { mutate } from "../lib/portal/actions.ts";
import { canOpen, projectView, reminders } from "../lib/portal/access.ts";
import { readState, readValue, transact } from "../lib/portal/store.ts";
import { stats } from "../lib/portal/model.ts";

for (const name of Object.keys(process.env))
  if (/^(KV_|UPSTASH_|VERCEL)/.test(name)) delete process.env[name];
process.env.LAIA_DB_PATH = ":memory:";
process.env.SESSION_SECRET = randomBytes(32).toString("hex");
const pw = randomBytes(24).toString("hex");
process.env.ADMIN_PASSWORD_HASH = await hashPassword(pw);
const [director, first, second, other, project] = Array.from(
  { length: 5 },
  () => randomUUID(),
);
const members = [director, first, second, other].map((id, i) => ({
  notionId: id,
  "Nome Completo": "Pessoa " + i,
  Status: i ? "Membro Efetivo" : "Diretor",
  "Áreas de atuação": [i === 3 ? "Pesquisa" : "Ensino"],
}));
const projects = [{ notionId: project, "Nome do Projeto": "Projeto" }];
const admin = (await authenticate(ADMIN_EMAIL, pw, "local")).sid;
const account = (id, op) =>
  mutate(admin, { action: "account", op, id, reason: "teste" });
const login = async (id) => {
  const { password } = await account(id, "reveal");
  const session = await authenticate(ADMIN_EMAIL, password, id);
  return { password, sid: session.sid };
};
await syncDirectory(members, projects);
const d = await login(director),
  m = await login(first);
const view = async (sid, section = "tarefas") => {
  const s = await readState();
  return projectView(s, current(s, sid), section);
};
test("migração idempotente, retirada única e recorte dos perfis", async () => {
  const before = await readState();
  assert.equal((await syncDirectory(members, projects)).unique, 4);
  assert.deepEqual((await readState()).users, before.users);
  await assert.rejects(account(first, "reveal"), Problem);
  await assert.rejects(view(d.sid, "gestao"), Problem);
  await assert.rejects(view(m.sid, "frequencia"), Problem);
  assert.equal((await view(d.sid)).people.length, 3);
  assert.equal((await view(m.sid)).people.length, 0);
  assert.ok(!JSON.stringify(await view(admin, "gestao")).includes("delivery"));
  assert.ok(!JSON.stringify(before).includes(m.password));
});
test("atribuição restrita, histórico, prazo, revisão, conclusão e remoção", async () => {
  const a = {
    action: "task",
    title: "Teste",
    description: "Descrição",
    team: "Ensino",
    priority: "Alta",
    people: [first, second],
    project,
    due: "2020-01-01",
    links: [],
  };
  await assert.rejects(mutate(d.sid, { ...a, people: [other] }), Problem);
  await assert.rejects(mutate(m.sid, a), Problem);
  await mutate(d.sid, a);
  const id = (await view(m.sid)).tasks[0].id;
  await transact((s) => {
    reminders(s, s.users[first]);
    reminders(s, s.users[first]);
  });
  assert.equal((await view(m.sid, "notificacoes")).unread, 2);
  await mutate(m.sid, { action: "seen" });
  assert.equal((await view(m.sid, "notificacoes")).unread, 0);
  const move = (sid, op) =>
    mutate(sid, { action: "advance", id, op, note: "Atualização" });
  await move(m.sid, "start");
  await move(m.sid, "review");
  await assert.rejects(move(m.sid, "approve"), Problem);
  await move(d.sid, "return");
  await move(m.sid, "review");
  await move(admin, "approve");
  assert.equal((await view(m.sid)).tasks[0].history.length, 6);
  assert.equal((await view(m.sid)).tasks[0].stage, "Concluída");
  await mutate(admin, {
    ...a,
    id,
    people: [other],
    team: "Pesquisa",
    project: "",
  });
  assert.equal((await view(m.sid)).tasks.length, 0);
  assert.equal((await view(d.sid)).tasks.length, 0);
  await assert.rejects(mutate(d.sid, { ...a, id }), Problem);
});
test("PDF privado, leitura individual, envio coletivo sem duplicação", async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  const pdf = new File([await doc.save()], "arquivo.pdf", {
    type: "application/pdf",
  });
  const a = {
    action: "send",
    subject: "Aviso",
    body: "Texto",
    all: false,
    teams: ["Ensino"],
    people: [first],
  };
  await assert.rejects(mutate(d.sid, a), Problem);
  await assert.rejects(
    mutate(admin, a, [
      new File(["%PDF-1.7"], "x.pdf", { type: "application/pdf" }),
    ]),
    Problem,
  );
  await mutate(admin, a, [pdf]);
  const msg = (await view(m.sid, "mensagens")).messages[0];
  assert.equal(Object.keys(msg.recipients).length, 1);
  const id = msg.files[0].id,
    s = await readState();
  assert.equal(canOpen(s, s.users[first], id).name, "arquivo.pdf");
  assert.throws(() => canOpen(s, s.users[other], id), Problem);
  assert.equal(Buffer.from(await readValue(id), "base64").length, pdf.size);
  assert.equal((await view(m.sid, "notificacoes")).unread, 2);
  await mutate(m.sid, { action: "read", id: msg.id });
  const recipients = (await view(admin, "mensagens")).messages[0].recipients;
  assert.equal(Object.keys(recipients).length, 3);
  assert.ok(recipients[first]);
  assert.equal(recipients[second], null);
  await mutate(admin, { ...a, teams: [] });
  await mutate(admin, { ...a, all: true });
  assert.equal((await view(admin, "mensagens")).messages.length, 3);
});
test("reuniões, justificativas, pendências e política de cálculo", async () => {
  for (const status of [
    "Pendente",
    "Presente",
    "Ausente",
    "Falta justificada",
  ]) {
    await mutate(admin, {
      action: "meeting",
      title: "Reunião",
      description: "",
      date: "2026-12-10",
      time: "18:00",
      team: "",
      people: [first],
      notes: "",
      kind: "Seleção",
    });
    const id = (await readState()).meetings[0].id;
    const a = {
      action: "attendance",
      id,
      person: first,
      status,
      reason: "Registro",
      notes: "",
    };
    await assert.rejects(mutate(d.sid, a), Problem);
    await mutate(admin, a);
  }
  const { meetings } = await view(admin, "frequencia");
  assert.equal(stats(meetings, first, true).rate, "33,3%");
  assert.equal(stats(meetings, first, false).rate, "50%");
  assert.equal(stats(meetings, second, true).rate, "Indisponível");
});
test("revogação imediata, banimento, reativação, redefinição e suspensão", async () => {
  await account(first, "BANNED");
  await assert.rejects(view(m.sid), Problem);
  assert.equal(await authenticate(ADMIN_EMAIL, m.password, first), null);
  await account(first, "ACTIVE");
  assert.ok(await authenticate(ADMIN_EMAIL, m.password, first));
  await account(first, "reset");
  assert.equal(await authenticate(ADMIN_EMAIL, m.password, first), null);
  const next = await login(first);
  await account(first, "revoke");
  await assert.rejects(view(next.sid), Problem);
  await account(first, "SUSPENDED");
  assert.equal(await authenticate(ADMIN_EMAIL, next.password, first), null);
  assert.ok(
    (await readState()).audit.some(
      (r) => r.target === first && r.text.includes("Banimento"),
    ),
  );
});

test("mudança de diretoria, revogação de escopo e proteção administrativa", async () => {
  const profile = {
    action: "profile",
    id: director,
    position: "Diretor",
    teams: ["Pesquisa"],
    role: "DIRECTOR",
    duty: "",
    since: "",
  };
  await assert.rejects(mutate(d.sid, profile), Problem);
  await assert.rejects(
    mutate(d.sid, { action: "account", op: "BANNED", id: other, reason: "" }),
    Problem,
  );
  await mutate(admin, profile);
  await assert.rejects(view(d.sid), Problem);
  const next = await login(director);
  const scoped = await view(next.sid);
  assert.ok(scoped.people.some((p) => p.id === other));
  assert.ok(!scoped.people.some((p) => p.id === first));
  assert.equal(scoped.tasks[0].team, "Pesquisa");
  await assert.rejects(
    mutate(next.sid, { action: "team", name: "Outra", previous: "" }),
    Problem,
  );
  await assert.rejects(syncDirectory(members, projects, next.sid), Problem);
});
test("limite de tentativas persiste entre chamadas", async () => {
  for (let i = 0; i < 5; i++)
    assert.equal(await authenticate("", "", "limite"), null);
  await assert.rejects(
    authenticate(ADMIN_EMAIL, pw, "limite"),
    (e) => e.status === 429,
  );
});
test("reuniões gerais e de diretoria, edição e auditoria", async () => {
  const a = {
    action: "meeting",
    title: "Equipe",
    description: "",
    date: "2026-12-12",
    time: "18:00",
    team: "Ensino",
    people: [],
    notes: "",
    kind: "Diretoria",
  };
  await mutate(admin, a);
  const meeting = (await readState()).meetings[0];
  assert.deepEqual(Object.keys(meeting.records), [second]);
  for (const status of ["Ausente", "Presente"])
    await mutate(admin, {
      action: "attendance",
      id: meeting.id,
      person: second,
      status,
      reason: "",
      notes: "Correção",
    });
  await mutate(admin, { ...a, kind: "Geral" });
  const s = await readState();
  assert.equal(Object.keys(s.meetings[0].records).length, 3);
  assert.equal(stats(s.meetings, second, true).rate, "100%");
  assert.ok(
    s.audit.some(
      (a) => a.target === second && a.text.includes("Ausente → Presente"),
    ),
  );
});

test("exportação exclusiva, campos copiáveis e retirada única", async () => {
  const { exportAccess } = await import("../lib/portal/export.ts");
  const directorSession = (await readState()).sessions;
  const key = Object.keys(directorSession).find(
    (k) => directorSession[k].user === director,
  );
  assert.ok(key);
  await assert.rejects(exportAccess(key), Problem);
  const pdf = await PDFDocument.load(await exportAccess(admin));
  const fields = pdf.getForm().getFields();
  assert.equal(fields.length, 4);
  assert.ok(fields.every((f) => f.getText().length > 0));
  await assert.rejects(exportAccess(admin), Problem);
});
