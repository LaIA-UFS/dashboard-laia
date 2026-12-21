import { asPresident } from "./president.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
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
import { accountRequest, strong, limit } from "../lib/portal/signup.ts";
import { stats, overdue } from "../lib/portal/model.ts";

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
const projects = [
  {
    notionId: project,
    "Nome do Projeto": "Projeto",
    participants: [first, second],
  },
];
const admin = (await authenticate(ADMIN_EMAIL, pw, "local")).sid;
const account = (id, op) =>
  mutate(admin, { action: "account", op, id, reason: "teste" });
const email = (id) => id + "@example.com";
const secrets = new Map();
const login = async (id) => {
  if (!secrets.has(id)) {
    const password = randomBytes(24).toString("hex"),
      claim = randomUUID();
    secrets.set(id, password);
    const hash = await hashPassword(password);
    await transact((s) => {
      (s.claims ??= []).push({
        id: claim,
        user: id,
        email: email(id),
        hash,
        verified: true,
        reset: false,
        expires: Date.now() + 300000,
      });
    });
    await mutate(admin, { action: "approval", id: claim, approve: true });
  }
  const password = secrets.get(id);
  const session = await authenticate(email(id), password, id);
  return { password, sid: session.sid };
};
await syncDirectory(members, projects);
const d = await login(director),
  m = await login(first);
const view = async (sid, section = "tarefas") => {
  const s = await readState();
  return projectView(s, current(s, sid), section);
};
test("migração idempotente, aprovação e recorte dos perfis", async () => {
  const before = await readState();
  assert.equal((await syncDirectory(members, projects)).unique, 4);
  assert.deepEqual((await readState()).users, before.users);
  await assert.rejects(account(first, "reveal"));
  await assert.rejects(view(d.sid, "gestao"), Problem);
  await assert.rejects(view(m.sid, "frequencia"), Problem);
  assert.equal((await view(d.sid)).people.length, 3);
  assert.equal((await view(m.sid)).people.length, 0);
  assert.ok(!JSON.stringify(await view(admin, "gestao")).includes("delivery"));
  assert.ok(!JSON.stringify(before).includes(m.password));
});
test("cadastro direto rejeita identidade desconhecida, conta existente e seleção por identificador", async () => {
  for (const identity of [
    { name: "Pessoa ausente" },
    { name: "Pessoa 1" },
    { user: second },
  ]) {
    await assert.rejects(
      accountRequest({
        action: "register",
        ...identity,
        email: email(second),
        password: "QualquerTeste9384",
        repeat: "QualquerTeste9384",
      }),
      Problem,
    );
  }
  assert.equal((await view(d.sid, "notificacoes")).approvals, undefined);
});
test("cadastro direto, confirmação e recusa compartilhada pela Executiva", async (t) => {
  const sid = randomUUID(),
    exec = randomUUID();
  await transact((s) => {
    s.users[exec] = {
      ...s.users.root,
      id: exec,
      name: "Representante",
      email: email(exec),
    };
    s.sessions[sid] = { user: exec, expires: Date.now() + 600000 };
  });
  for (const k of [
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REFRESH_TOKEN",
  ]) {
    const old = process.env[k];
    process.env[k] = "test";
    t.after(() => {
      if (old === undefined) delete process.env[k];
      else process.env[k] = old;
    });
  }
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (String(url).startsWith("https://api.pwnedpasswords.com/range/"))
      return new Response("0".repeat(35) + ":0");
    if (String(url) === "https://oauth2.googleapis.com/token")
      return Response.json({ access_token: "test" });
    assert.equal(
      String(url),
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    );
    calls++;
    return Response.json({ id: "test" });
  });
  const password = randomBytes(20).toString("hex");
  const data = {
    action: "register",
    name: " PESSÔA   2 ",
    email: email(second),
    password,
    repeat: password,
    role: "EXECUTIVE",
  };
  await accountRequest(data);
  assert.equal(calls, 1);
  assert.deepEqual((await view(admin, "notificacoes")).approvals, []);
  const c = (await readState()).claims.find((x) => x.user === second);
  const code = createHmac("sha256", process.env.SESSION_SECRET)
    .update("account:" + c.id)
    .digest("hex");
  await accountRequest({ action: "confirm", code, password });
  for (const session of [admin, sid]) {
    const v = await view(session, "notificacoes");
    assert.equal(v.approvals.length, 1);
    assert.equal(v.approvals[0].name, "Pessoa 2");
    assert.equal(v.approvals[0].email, data.email);
    assert.equal((await view(session, "contador")).unread, 1);
    assert.ok(!JSON.stringify(v).includes(c.hash));
  }
  for (const session of [d.sid, m.sid]) {
    assert.ok(
      !JSON.stringify(await view(session, "notificacoes")).includes(data.email),
    );
    await assert.rejects(
      mutate(session, { action: "approval", id: c.id, approve: false }),
      Problem,
    );
  }
  await mutate(sid, { action: "seen" });
  assert.equal((await view(sid, "notificacoes")).unread, 0);
  assert.equal((await view(admin, "notificacoes")).unread, 1);
  await mutate(sid, { action: "approval", id: c.id, approve: false });
  await assert.rejects(
    mutate(admin, { action: "approval", id: c.id, approve: true }),
    Problem,
  );
  assert.equal((await view(admin, "notificacoes")).unread, 0);
  assert.equal((await readState()).users[second].email, undefined);
  await transact((s) => {
    delete s.sessions[sid];
    delete s.users[exec];
  });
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
  assert.deepEqual((await view(d.sid)).projects[0].participants, [
    first,
    second,
  ]);
  await assert.rejects(mutate(admin, { ...a, people: [other] }), Problem);
  await mutate(d.sid, a);
  const queued = (await readState()).jobs.filter((j) => j.task);
  assert.deepEqual(
    queued.map((j) => j.user),
    [first],
  );
  assert.ok(
    (await readState()).notices.some((n) => n.task && n.user === second),
  );
  assert.ok(queued.every((j) => j.assigned && j.status === "pending"));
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
  const remove = { action: "removeCompleted", id, person: first };
  await assert.rejects(mutate(d.sid, remove), Problem);
  await move(m.sid, "start");
  await move(m.sid, "review");
  await assert.rejects(move(m.sid, "approve"), Problem);
  await move(d.sid, "return");
  await move(m.sid, "review");
  await move(admin, "approve");
  assert.equal((await view(m.sid)).tasks[0].history.length, 6);
  assert.equal((await view(m.sid)).tasks[0].stage, "Concluída");
  await assert.rejects(mutate(m.sid, remove), Problem);
  await mutate(d.sid, remove);
  assert.deepEqual((await view(d.sid)).tasks[0].people, [second]);
  assert.deepEqual((await readState()).tasks[0].completedBy, [first, second]);
  assert.equal((await view(m.sid)).tasks.length, 0);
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
test("Somente o autor com papel de gestão exclui a tarefa de todos, inclusive antes da entrega", async () => {
  const task = {
    action: "task",
    title: "Remover",
    description: "Atividade",
    team: "Ensino",
    project: "",
    people: [first, second],
    priority: "Alta",
    due: "2031-01-02",
    links: [],
  };
  for (const sid of [admin, d.sid]) {
    await mutate(sid, task);
    const id = (await view(sid)).tasks[0].id;
    const remove = { action: "deleteTask", id };
    await assert.rejects(mutate(m.sid, remove), Problem);
    await assert.rejects(
      mutate(sid === admin ? d.sid : admin, remove),
      Problem,
    );
    await mutate(sid, remove);
    const s = await readState();
    for (const user of [
      s.users.root,
      s.users[first],
      s.users[second],
      s.users[director],
    ]) {
      assert.ok(
        !projectView(s, user, "tarefas").tasks.some((t) => t.id === id),
      );
      assert.ok(
        !projectView(s, user, "calendario").events.some((e) => e.id === id),
      );
    }
    assert.ok(!s.notices.some((n) => n.task === id));
    assert.ok(!s.jobs.some((j) => j.task === id));
    assert.ok(s.audit.some((a) => a.target === id));
  }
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
  await assert.rejects(mutate(m.sid, a), Problem);
  const request = randomUUID();
  await Promise.all([
    mutate(admin, { ...a, request }, [pdf]),
    mutate(admin, { ...a, request }, [pdf]),
  ]);
  assert.equal((await readState()).messages.length, 1);
  const msg = (await view(m.sid, "mensagens")).messages[0];
  assert.equal(Object.keys(msg.recipients).length, 1);
  const id = msg.files[0].id,
    s = await readState();
  const outside = { ...s.users[other], role: "EXECUTIVE" };
  const recipient = { ...s.users[first], role: "EXECUTIVE" };
  const copy = structuredClone(s);
  copy.notices.push({
    ...s.notices.find((n) => n.message === msg.id),
    user: other,
  });
  copy.audit.unshift({
    actor: "root",
    target: msg.id,
    text: "Mensagem enviada · Reservado",
    at: msg.at,
  });
  for (const section of ["gestao", "mensagens", "notificacoes"]) {
    const result = projectView(copy, outside, section);
    assert.equal(result.messages.length, 0);
    assert.ok(!result.notices.some((n) => n.message === msg.id));
    assert.ok(!JSON.stringify(result.audit).includes("Reservado"));
  }
  assert.ok(!s.audit.some((row) => row.text.includes(a.subject)));
  assert.throws(() => canOpen(s, outside, id), Problem);
  assert.equal(canOpen(s, s.users.root, id).id, id);
  assert.deepEqual(
    Object.keys(projectView(s, recipient, "mensagens").messages[0].recipients),
    [first],
  );
  assert.equal(canOpen(s, s.users[first], id).name, "arquivo.pdf");
  assert.throws(() => canOpen(s, s.users[other], id), Problem);
  assert.equal(Buffer.from(await readValue(id), "base64").length, pdf.size);
  assert.equal((await view(m.sid, "notificacoes")).unread, 1);
  await mutate(m.sid, { action: "read", id: msg.id });
  const recipients = (await view(admin, "mensagens")).messages[0].recipients;
  assert.equal(Object.keys(recipients).length, 3);
  assert.ok(recipients[first]);
  assert.equal(recipients[second], null);
  await mutate(admin, { ...a, teams: [] });
  await mutate(admin, { ...a, all: true });
  assert.equal((await view(admin, "mensagens")).messages.length, 3);
  assert.equal(
    (await view(admin, "notificacoes")).notices.filter(
      (n) => n.message === msg.id,
    ).length,
    1,
  );
  const messages = (await view(m.sid, "mensagens")).messages;
  await assert.rejects(
    mutate(d.sid, { action: "readMessages", ids: messages.map((m) => m.id) }),
    Problem,
  );
  await mutate(m.sid, {
    action: "readMessages",
    ids: messages.map((m) => m.id),
  });
  assert.ok(
    (await view(m.sid, "mensagens")).messages.every((m) => m.recipients[first]),
  );
  const remove = { action: "deleteMessage", id: msg.id };
  await assert.rejects(mutate(m.sid, remove), Problem);
  await mutate(admin, remove);
  assert.equal(await readValue(id), null);
  assert.ok(!(await readState()).notices.some((n) => n.message === msg.id));
  assert.ok(
    !(await view(m.sid, "mensagens")).messages.some((x) => x.id === msg.id),
  );
});
test("reuniões, justificativas, pendências e política de cálculo", async (t) => {
  const president = await asPresident(t);
  for (const status of [
    "Pendente",
    "Presente",
    "Ausente",
    "Falta justificada",
  ]) {
    await mutate(president, {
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
    await mutate(president, a);
  }
  const { meetings } = await view(president, "frequencia");
  assert.equal(stats(meetings, first, true).rate, "33,3%");
  assert.equal(stats(meetings, first, false).rate, "50%");
  assert.equal(stats(meetings, second, true).rate, "Indisponível");
});
test("revogação imediata, banimento, reativação e suspensão", async () => {
  await account(first, "BANNED");
  await assert.rejects(view(m.sid), Problem);
  assert.equal(await authenticate(email(first), m.password, first), null);
  await account(first, "ACTIVE");
  assert.ok(await authenticate(email(first), m.password, first));
  await assert.rejects(account(first, "reset"));
  const next = await login(first);
  await account(first, "revoke");
  await assert.rejects(view(next.sid), Problem);
  await account(first, "SUSPENDED");
  assert.equal(await authenticate(email(first), next.password, first), null);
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
  await assert.rejects(mutate(d.sid, profile));
  await assert.rejects(
    mutate(d.sid, { action: "account", op: "BANNED", id: other, reason: "" }),
    Problem,
  );
  await assert.rejects(mutate(admin, profile));
  members[0]["Áreas de atuação"] = ["Pesquisa"];
  await syncDirectory(members, projects);
  await assert.rejects(view(d.sid), Problem);
  const next = await login(director);
  const scoped = await view(next.sid);
  assert.ok(scoped.people.some((p) => p.id === other));
  assert.ok(!scoped.people.some((p) => p.id === first));
  assert.equal(scoped.tasks[0].team, "Pesquisa");
  await assert.rejects(
    mutate(next.sid, { action: "team", name: "Outra", previous: "" }),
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
test("reuniões gerais e de diretoria, edição e auditoria", async (t) => {
  const president = await asPresident(t);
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
  await mutate(president, a);
  const meeting = (await readState()).meetings[0];
  assert.deepEqual(Object.keys(meeting.records), [second]);
  for (const status of ["Ausente", "Presente"])
    await mutate(president, {
      action: "attendance",
      id: meeting.id,
      person: second,
      status,
      reason: "",
      notes: "Correção",
    });
  await mutate(president, { ...a, kind: "Geral" });
  const s = await readState();
  assert.equal(Object.keys(s.meetings[0].records).length, 4);
  assert.equal(stats(s.meetings, second, true).rate, "100%");
  assert.ok(
    s.audit.some(
      (a) => a.target === second && a.text.includes("Ausente → Presente"),
    ),
  );
});

test("a tarefa aguarda o cadastro e gera um único e-mail por responsável confirmado", async () => {
  const request = randomUUID();
  const task = {
    request,
    action: "task",
    title: "Cadastro",
    description: "Entrega",
    team: "",
    project: "",
    people: [first, second],
    priority: "Alta",
    due: "",
    links: [],
  };
  await assert.rejects(mutate(admin, task), Problem);
  await account(first, "ACTIVE");
  await mutate(admin, task);
  await mutate(admin, task);
  const s = await readState();
  const tasks = s.tasks.filter((t) => t.title === task.title);
  assert.equal(tasks.length, 1);
  assert.deepEqual(
    s.jobs.filter((j) => j.task === tasks[0].id).map((j) => j.user),
    [first],
  );
  assert.ok(s.notices.some((n) => n.user === second && n.task === tasks[0].id));
});
test("confirmação exige a senha do cadastro, aprovação executiva e uso único", async () => {
  const id = randomUUID(),
    password = randomBytes(20).toString("hex");
  const hash = await hashPassword(password);
  const code = createHmac("sha256", process.env.SESSION_SECRET)
    .update("account:" + id)
    .digest("hex");
  await transact((s) => {
    s.claims.push({
      id,
      user: second,
      email: email(second),
      hash,
      expires: Date.now() + 300000,
      reset: false,
    });
  });
  const approve = { action: "approval", id, approve: true };
  await assert.rejects(mutate(admin, approve), Problem);
  await assert.rejects(
    accountRequest({ action: "confirm", code, password: "incorreta12345" }),
    Problem,
  );
  await accountRequest({ action: "confirm", code, password });
  await assert.rejects(
    accountRequest({ action: "confirm", code, password }),
    Problem,
  );
  assert.equal(await authenticate(email(second), password, second), null);
  const notifications = await view(admin, "notificacoes");
  assert.equal(notifications.approvals[0].email, email(second));
  assert.equal(notifications.approvals[0].read, false);
  assert.equal((await view(admin, "gestao")).approvals, undefined);
  await assert.rejects(mutate((await login(director)).sid, approve), Problem);
  await mutate(admin, { action: "seen", id });
  const seen = await view(admin, "notificacoes");
  assert.equal(seen.approvals[0].read, true);
  assert.equal(seen.unread, notifications.unread - 1);
  await mutate(admin, approve);
  assert.deepEqual((await view(admin, "notificacoes")).approvals, []);
  await assert.rejects(mutate(admin, approve), Problem);
  const state = await readState();
  const task = state.tasks.find((t) => t.title === "Cadastro");
  assert.deepEqual(
    state.jobs
      .filter((j) => j.task === task.id)
      .map((j) => j.user)
      .sort(),
    [first, second].sort(),
  );
  assert.equal(
    (await authenticate(email(second), password, second)).role,
    "MEMBER",
  );
  await assert.rejects(
    accountRequest({
      action: "register",
      email: email(second),
      user: second,
      password,
      repeat: password,
    }),
    Problem,
  );
});
test("limite de cadastro, senha fraca e horário de Brasília", async () => {
  for (let i = 0; i < 8; i++) await limit("cadastro");
  await assert.rejects(limit("cadastro"), (e) => e.status === 429);
  await assert.rejects(strong("Fulano#178452abc", "Fulano Silva"), Problem);
  await assert.rejects(strong("1234567890asdf", "Pessoa"), Problem);
  const t = { due: "2026-12-12", time: "14:30", stage: "Em andamento" };
  assert.equal(overdue(t, new Date("2026-12-12T17:29:00Z")), false);
  assert.equal(overdue(t, new Date("2026-12-12T17:31:00Z")), true);
});
test("migração preserva autoria, encerra acesso coletivo após login e revoga desligados", async () => {
  const exec = randomUUID();
  members.push({
    notionId: exec,
    "Nome Completo": "Executiva",
    Status: "Presidente",
    "Áreas de atuação": ["Exec"],
  });
  await syncDirectory(members, projects);
  const before = await readState();
  assert.ok(before.sessions[admin]);
  const session = await login(exec);
  assert.equal(current(await readState(), session.sid).role, "EXECUTIVE");
  await assert.rejects(view(admin), Problem);
  assert.equal(await authenticate(ADMIN_EMAIL, pw, "local"), null);
  assert.deepEqual((await readState()).messages, before.messages);
  members.at(-1).Status = "Desvinculado";
  await syncDirectory(members, projects);
  await assert.rejects(view(session.sid), Problem);
  assert.equal(await authenticate(email(exec), session.password, "exec"), null);
});
