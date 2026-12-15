import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { courseName, courseCounts } from "../lib/courses.ts";
import {
  currentScore,
  period,
  eligiblePeople,
  evaluate,
  refreshScores,
  ledger,
  preserve,
  classify,
} from "../lib/portal/performance.ts";
import { mutate } from "../lib/portal/actions.ts";
import { transact, readState } from "../lib/portal/store.ts";
for (const key of Object.keys(process.env))
  if (/^(KV_|UPSTASH_|VERCEL)/.test(key)) delete process.env[key];
process.env.LAIA_DB_PATH = ":memory:";
const now = Date.parse("2026-12-15T14:00:00-03:00");
const range = period(now);
const date = "2026-12-10";
const created = "2026-11-20T12:00:00Z";
const early = "2026-12-09T12:00:00Z";
const late = "2026-12-12T12:00:00Z";
const task = (id, finished, extra = {}) => ({
  id,
  created,
  people: ["x"],
  stage: finished ? "Concluída" : "A fazer",
  due: date,
  finished,
  ...extra,
});
const sample = () => ({
  users: { x: { since: "01/11/2026" } },
  tasks: [task("a", early), task("b", late), task("c")],
  meetings: [],
});
const meeting = (status, date = "2026-12-01") => ({
  id: randomUUID(),
  date,
  time: "09:00",
  records: { x: { status, at: early } },
});
test("catálogo UFS, campi, modalidades e conservação do total", () => {
  const rows = [
    " Ciência DA  computacao ",
    "CIENCIA DA COMPUTACAO - Sao Cristovao - Presencial",
    "Ciência da Computação (São Cristóvão) (EaD)",
    "Engenharia de Computação – São Cristóvão – Presencial",
    null,
  ].map((curso) => ({ curso }));
  assert.equal(
    courseName("Ciência da Computação · São Cristóvão · Presencial"),
    "Ciência da Computação",
  );
  const before = structuredClone(rows);
  const groups = courseCounts(rows);
  assert.equal(groups.length, 3);
  assert.deepEqual(groups[0], {
    Curso: "Ciência da Computação",
    Quantidade: 3,
  });
  assert.equal(
    groups.reduce((a, b) => a + b.Quantidade, 0),
    rows.length,
  );
  assert.deepEqual(rows, before);
  assert.equal(courseName("ADMINISTRACAO - ITABAIANA - EAD"), "Administração");
});
test("quatro dimensões, prazo da entrega aceita e revisão", () => {
  const s = sample();
  s.meetings = ["Presente", "Ausente", "Pendente", "Falta justificada"].map(
    (x) => meeting(x),
  );
  s.meetings.push(
    meeting("Ausente", "2026-10-25"),
    meeting("Ausente", "2027-01-01"),
  );
  ledger(s).reviews.a = [{ at: late, checks: [true, true, true, false] }];
  const r = evaluate(s, "x", range);
  assert.deepEqual(
    r.dimensions.map((p) => p.value),
    [0.5, 2 / 3, 0.5, 0.75],
  );
  assert.equal(r.records, 5);
  assert.equal(r.score, 5.8);
  s.tasks[1].submitted = early;
  assert.equal(evaluate(s, "x", range).score, 7.6);
  s.users.x.since = "";
  assert.equal(evaluate(s, "x", range).dimensions[2].count, 0);
});
test("pesos proporcionais, equivalência e exclusões", () => {
  const s = sample();
  const r = evaluate(s, "x", range);
  assert.equal(r.score, 5.8);
  assert.deepEqual(
    r.dimensions.map((p) => p.share),
    [0.5, 0.5, 0, 0],
  );
  s.tasks.push(
    ...structuredClone(s.tasks).map((t) => ({ ...t, id: randomUUID() })),
    task("future", null, { due: "2027-01-01" }),
    task("none", late, { due: "" }),
    task("cancelled", early, { cancelled: late }),
  );
  assert.equal(evaluate(s, "x", range).score, r.score);
  assert.equal(evaluate(s, "x", range).records, 6);
  s.tasks = [];
  assert.equal(evaluate(s, "x", range).score, null);
  s.meetings = [meeting("Presente"), meeting("Presente")];
  assert.equal(evaluate(s, "x", range).score, null);
  s.meetings.push(meeting("Presente"));
  assert.equal(evaluate(s, "x", range).score, 10);
  assert.deepEqual([5.9, 6, 7, 8, 9, 10].map(classify), [
    "Necessita atenção",
    "Regular",
    "Bom",
    "Muito bom",
    "Excelente",
    "Excelente",
  ]);
});
test("janela, acumulado, prazo alterado e histórico de presença", () => {
  const s = sample();
  s.tasks[2].due = "2026-12-14";
  const cutoff = period(now, "2026-12-14");
  preserve(s, s.tasks[2], "root", "2026-12-15T10:00:00Z");
  s.tasks[2].due = "2027-01-01";
  assert.equal(evaluate(s, "x", cutoff).records, 3);
  assert.equal(evaluate(s, "x", range).records, 2);
  s.users.x.since = "2025-01-01";
  const m = meeting("Falta justificada");
  s.meetings.push(m, meeting("Presente", "2026-02-01"));
  ledger(s).attendance[m.id + "/x"] = [
    { value: "Ausente", until: "2026-12-15T10:00:00Z" },
  ];
  assert.equal(evaluate(s, "x", cutoff).dimensions[2].value, 0);
  assert.equal(evaluate(s, "x", range).dimensions[2].value, null);
  assert.equal(evaluate(s, "x", period(now, undefined, true)).records, 3);
});
test("vencimento sem sessão e notas limítrofes", () => {
  const s = sample();
  s.tasks = s.tasks.map((t) => ({
    ...t,
    stage: "A fazer",
    finished: undefined,
  }));
  refreshScores(s, Date.parse(early));
  assert.equal(s.performance.daily.values.x, null);
  assert.equal(currentScore(s, "x", now), 0);
  refreshScores(s, now);
  assert.equal(s.performance.daily.values.x, 0);
});
test("escopos, mudanças autorizadas, qualidade, reabertura e cancelamento", async () => {
  const [member, director, other] = [randomUUID(), randomUUID(), randomUUID()];
  await transact((s) => {
    s.teams = ["A", "B"];
    for (const id of ["root", member, director, other]) {
      if (id !== "root")
        s.users[id] = {
          ...s.users.root,
          id,
          role: id === member ? "MEMBER" : "DIRECTOR",
          teams: [id === other ? "B" : "A"],
        };
      s.sessions[id] = { user: id, expires: Date.now() + 60000 };
    }
  });
  const initial = await readState();
  const ids = (id) =>
    eligiblePeople(initial, initial.users[id])
      .map((p) => p.id)
      .sort();
  assert.deepEqual(ids(member), [member]);
  assert.deepEqual(ids(director), [member, director].sort());
  assert.equal(ids("root").length, 3);
  const input = {
    action: "task",
    title: "Entrega",
    team: "A",
    description: "Revisar",
    priority: "Alta",
    people: [member],
    project: "",
    due: date,
    links: [],
  };
  await mutate(director, input);
  const id = (await readState()).tasks[0].id;
  await assert.rejects(mutate(other, { ...input, id, due: "" }));
  await mutate(director, { ...input, id, due: "2026-12-11" });
  const move = (who, op) =>
    mutate(who, { action: "advance", id, op, note: "Registro" });
  await move(member, "start");
  await move(member, "review");
  await move(director, "approve");
  const q = { action: "quality", id, checks: [true, true, true, false] };
  await assert.rejects(mutate(member, q));
  await assert.rejects(mutate(other, q));
  await mutate(director, q);
  await assert.rejects(mutate(director, q));
  await assert.rejects(mutate(director, { ...input, id }));
  const current = async () =>
    evaluate(await readState(), member, period(Date.now(), undefined, true));
  assert.equal((await current()).dimensions[3].value, 0.75);
  await move(director, "reopen");
  assert.equal((await current()).dimensions[3].value, null);
  await assert.rejects(move(member, "cancel"));
  await move(director, "cancel");
  assert.equal((await current()).records, 0);
});
