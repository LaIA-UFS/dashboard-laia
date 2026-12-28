import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { apiPolicy } from "../lib/auth/api-policy.ts";
import {
  destinations,
  issuePermit,
  sendReport,
} from "../lib/portal/ouvidoria.ts";
import { readState, transact } from "../lib/portal/store.ts";
import { purgeExpired } from "../lib/portal/retention.ts";

for (const k of Object.keys(process.env))
  if (/^(UPSTASH|KV_|VERCEL|NOTION_)/.test(k)) delete process.env[k];
process.env.LAIA_DB_PATH = ":memory:";
process.env.SESSION_SECRET = randomUUID();
const member = {
  id: "p1",
  name: "Remetente fictício",
  role: "MEMBER",
  position: "Membro",
  teams: ["Ensino"],
  status: "ACTIVE",
  email: "a@example.invalid",
  pending: false,
};
const director = {
  ...member,
  id: "p2",
  name: "Diretor fictício",
  teams: ["Marketing"],
  role: "DIRECTOR",
  position: "Diretor",
  email: "b@example.invalid",
};
const make = () => issuePermit(member, Date.now() + 60000);
test("Ouvidoria: emissão só para contas individuais ativas, destino definido pelo servidor", async () => {
  assert.equal(apiPolicy("POST", "/api/ouvidoria/acesso"), "session");
  assert.equal(apiPolicy("POST", "/api/ouvidoria"), "anonymous-ticket");
  assert.equal(apiPolicy("GET", "/api/ouvidoria"), "deny");
  for (const change of [
    { id: "root" },
    { status: "SUSPENDED" },
    { pending: true },
    { trial: true },
    { detached: true },
    { local: true },
  ]) {
    assert.throws(() =>
      issuePermit({ ...member, ...change }, Date.now() + 1000),
    );
  }
  assert.throws(() => issuePermit(member, 0));
  for (const change of [
    { role: "MEMBER" },
    { position: "Membro" },
    { teams: ["Exec"] },
    { detached: true },
    { pending: true },
    { trial: true },
    { local: true },
    { status: "SUSPENDED" },
    { email: member.email },
    { email: "a@example.invalid,evil@example.invalid" },
  ])
    assert.equal(
      destinations({ users: { member, director: { ...director, ...change } } })
        .size,
      0,
    );
  assert.equal(
    destinations({
      users: {
        director,
        other: { ...director, id: "p3", email: "other@example.invalid" },
      },
    }).size,
    0,
  );
});
test("Ouvidoria: nenhum histórico pessoal, uso único e rejeição de endereço injetado", async () => {
  await transact((s) => Object.assign(s.users, { p1: member, p2: director }));
  const calls = [],
    send = async (...args) => calls.push(args);
  const ticket = await make(),
    message = "Relato de teste confidencial";
  const payload = { ticket, message, team: "Marketing" };
  for (const invalid of [
    { team: "Ensino" },
    { team: "b@example.invalid" },
    { message: " " },
    { ticket: ticket + "!" },
    { from: member.email },
    { cc: member.email },
    { message: "x".repeat(4001) },
  ])
    await assert.rejects(sendReport({ ...payload, ...invalid }, send));
  assert.equal(calls.length, 0);
  const results = await Promise.allSettled([
    sendReport(payload, send),
    sendReport(payload, send),
  ]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.deepEqual(calls, [[message, "Marketing", director.email]]);
  await sendReport({ ...payload, team: "", ticket: await make() }, send);
  assert.deepEqual(calls[1], [message, "", undefined]);
  const s = await readState();
  assert.equal(s.audit.length, 0);
  assert.equal(s.notices.length, 0);
  assert.ok(!JSON.stringify(s).includes(message));
  assert.ok(!JSON.stringify(s).includes(ticket));
  assert.ok(!JSON.stringify(s.attempts).includes(member.id));
  purgeExpired(s, Date.now() + 700000);
  assert.deepEqual(s.attempts, {});
  const stale = await make();
  await transact((s) => {
    s.users.p2.role = "MEMBER";
  });
  await assert.rejects(sendReport({ ...payload, ticket: stale }, send));
  assert.equal(calls.length, 2);
  await assert.rejects(
    sendReport({ ...payload, ticket: await make(), team: "" }, async () => {
      throw Error("mail failure");
    }),
  );
});
