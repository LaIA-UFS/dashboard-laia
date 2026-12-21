import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { getResponseStoreConfig } from "../lib/forms/response-store.ts";
import { getNotionConfig } from "../lib/notion/config.ts";
import { publicRequest } from "../lib/portal/signup.ts";
import { syncDirectory } from "../lib/portal/accounts.ts";
import { readState, transact } from "../lib/portal/store.ts";
import { mutate } from "../lib/portal/actions.ts";
import { calendar, reminderMail, scheduled } from "../lib/portal/calendar.ts";
import { reminders } from "../lib/portal/access.ts";
import { today } from "../lib/portal/model.ts";
import { deliver } from "../lib/portal/mail.ts";

for (const key of Object.keys(process.env))
  if (/^(UPSTASH|KV_|VERCEL)/.test(key)) delete process.env[key];
process.env.LAIA_DB_PATH = ":memory:";

test("prévia não recebe credencial Notion nem compartilha as chaves das respostas", () => {
  const env = { NOTION_TOKEN: "example", KV_REST_API_URL: "https://example.invalid", KV_REST_API_TOKEN: "test" };
  const preview = { ...env, VERCEL_ENV: "preview" };
  assert.equal(getNotionConfig(preview).token, "");
  assert.notEqual(getResponseStoreConfig(preview).prefix, getResponseStoreConfig(env).prefix);
});

test("cadastro público não lista pessoas e responde antes de consultar identidades", async t => {
  const jobs = [];
  const defer = job => jobs.push(job);
  await assert.rejects(publicRequest({action: "directory"}, defer));
  t.mock.method(globalThis, "fetch", async () => new Response("A".repeat(35) + ":0"));
  const password = randomBytes(20).toString("hex");
  const send = name => publicRequest({action: "register", name, password, repeat: password, email: "user@example.org"}, defer);
  assert.equal(await send("Nome Um"), await send("Nome Dois"));
  assert.equal(jobs.length, 2);
});

test("aprovação revalida contato e sincronização invalida solicitações antigas", async () => {
  const id = randomUUID(), claim = randomUUID();
  const row = { notionId: id, "Nome Completo":"Nome Um", Status:"Membro Efetivo",
    "Áreas de atuação":["Ensino"], contact: "user@example.org" };
  await syncDirectory([row], []);
  await transact(s => {
    s.sessions.admin = {user:"root", expires:Date.now()+60000};
    s.claims = [{id:claim, user:id, email:"old@example.org", hash:"test",
      verified:true, reset:false, expires:Date.now()+60000}];
  });
  await assert.rejects(mutate("admin", {action:"approval",id:claim,approve:true}), /contato mudou/);
  await syncDirectory([{...row,contact:"new@example.org"}], []);
  const s = await readState();
  assert.equal(s.claims.length, 0);
  assert.equal(s.users[id].email, undefined);
});

test("convocado recebe somente seu vínculo e lembrete sem link nem notas", () => {
  const u = {id:"a",role:"MEMBER",teams:[],status:"ACTIVE",name:"Pessoa",contact:"user@example.org"};
  const s = {tasks:[],projects:[],notices:[],meetings:[],users:{a:u},events:[{
    id:"e",people:["a","b"],groups:[],notes:"reservado",link:"https://example.org",
    start:today()+"T12:00",end:today()+"T13:00", title:"Encontro",kind:"Reunião",
  }]};
  const [entry] = calendar(s,u);
  assert.deepEqual(entry.people,["a"]);
  assert.equal(entry.notes,"");
  const [item] = scheduled(s,u);
  assert.doesNotMatch(reminderMail(s,u,item.key).body,/reservado|example.org/);
  reminders(s,u);
  assert.equal(s.notices.length,1);
  assert.equal(s.jobs?.length || 0,0);
});

test("ata não pode ser encaminhada a outro endereço", async () => {
  await assert.rejects(deliver("outro@example.org","Ata","","","/","id",
    {filename:"ata.pdf",content:Buffer.alloc(1)}), /Destinatário inválido para ata/);
});
