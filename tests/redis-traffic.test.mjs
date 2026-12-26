import test from "node:test";
import assert from "node:assert/strict";
import { readState, transact, readValue } from "../lib/portal/store.ts";
import { collectExpired } from "../lib/portal/retention.ts";

for (const key of Object.keys(process.env))
  if (/^(UPSTASH|KV_|VERCEL|NOTION_)/.test(key)) delete process.env[key];
Object.assign(process.env, { LAIA_DB_PATH: ":memory:" });

test("coleta só temporários vencidos e não grava de novo sem mudanças", async () => {
  const now = Date.now(), day = 86400000;
  await transact(s => {
    s.googleAgenda = { since: 1, lease: now + 1, settings: true };
    s.sheetLease = now - 2*day;
    s.sessions.expired = {user:"root", expires:now};
    s.sessions.active = {user:"root", expires:now+day};
    s.attempts.global = {expires:now+day, count:2};
    s.meetings = [{id:"preservar", records:{}, sample:{end:now}, minutesLease:now-day*2},
      {id:"enviado", minutesSent:now-1, minutesNext:now+1, lease:now+1}];
    s.recallJobs = {keep:{meeting:"preservar",at:now-5*day},old:{meeting:"enviado",at:now-5*day}};
    s.audit.push({target:"test"});
  });
  assert.ok(await collectExpired(now)>0);
  const s = await readState();
  assert.equal(s.sheetLease,undefined);
  assert.equal(s.googleAgenda.lease,now+1);
  assert.deepEqual(Object.keys(s.sessions),["active"]);
  assert.equal(s.attempts.global.count,2);
  assert.deepEqual(Object.keys(s.recallJobs),["keep"]);
  assert.equal(s.meetings[0].minutesLease,undefined);
  assert.equal(s.meetings[1].minutesSent,now-1);
  assert.equal(s.meetings[1].lease,now+1);
  assert.equal(s.audit.length,1);
  assert.equal(await collectExpired(now),0);
  assert.deepEqual(await readState(),s);
});

test("Redis confirma cada leitura, mantém revogações e preserva JSON UTF-8 em conflitos", async t => {
  const original = await readState();
  original.audit.push({text:"a".repeat(120000)});
  original.users.root.name = "João 👩🏽‍💻";
  const records = new Map();
  let bytes=0, writes=0, offline=false;
  const key="laia:portal:v1:fake:state";
  records.set(key, JSON.stringify(original));
  // Emulate the REST boundary without any external service or credentials.
  const execute = args => {
    if (args[0]==="GET") return records.get(args[1]) ?? null;
    assert.equal(args[0],"EVAL");
    const [, , count, stateKey] = args, raw=records.get(stateKey);
    const argv=args.slice(3+count);
    if (argv.length===1) return raw?.startsWith(argv[0]) ? 1 : raw ?? null;
    const [rev,old,header,left,right,value,...files]=argv;
    if ((raw ? JSON.parse(raw).rev : 0)!==rev || (old && !raw.startsWith(old))) return 0;
    const buf=Buffer.from(raw??"");
    const updated=old ? header+buf.subarray(old.length,old.length+left).toString()+value+
      buf.subarray(buf.length-right).toString() : value;
    assert.equal(JSON.parse(updated).rev,rev+1);
    records.set(stateKey,updated);
    for(let i=0;i<files.length;i+=2) records.set(files[i],files[i+1]);
    for(const k of args.slice(4,3+count)) records.delete(k);
    writes++;
    return 1;
  };
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    assert.equal(url,"https://redis.invalid");
    if (offline) return new Response(null,{status:503});
    const args=JSON.parse(opts.body);
    const result=execute(args);
    bytes+=Buffer.byteLength(opts.body)+Buffer.byteLength(JSON.stringify({result}));
    return Response.json({result});
  });
  Object.assign(process.env,{VERCEL_ENV:"production",NOTION_MEMBERS_DATA_SOURCE_ID:"fake",
    KV_REST_API_URL:"https://redis.invalid", KV_REST_API_TOKEN:"unit"});
  assert.deepEqual(await readState(),original);
  await transact((s,f)=>{s.synced=1; f.doc="conteúdo";});
  assert.equal(await readValue("doc"),"conteúdo");
  bytes=0;
  for(const name of ["João 👩🏻‍💻","João 🐈","João 🐉","Joá","🚀"]) {
    await transact(s=>{s.users.root.name=name;});
    const raw=JSON.parse(records.get(key));
    assert.equal(raw.users.root.name,name);
    assert.deepEqual(raw.audit,original.audit);
  }
  assert.ok(bytes<10000);
  const copy=await readState();
  copy.users.root.name="alterado";
  assert.equal((await readState()).users.root.name,"🚀");
  const before=writes;
  await transact(()=>{});
  assert.equal(writes,before);
  await Promise.all([transact(s=>{s.synced++;}),transact(s=>{s.synced++;})]);
  assert.equal((await readState()).synced,3);
  await transact((s,f)=>{f.doc=null;});
  assert.equal(await readValue("doc"),null);
  const fresh=JSON.parse(records.get(key));
  fresh.rev++; fresh.sessions={};
  records.set(key,JSON.stringify(fresh));
  assert.deepEqual((await readState()).sessions,{});
  offline=true;
  await assert.rejects(readState(),/Redis/);
  offline=false;
  assert.equal((await readState("isolated")).rev,0);
  assert.equal((await readState()).synced,3);
  records.delete(key);
  await assert.rejects(readState(),/Estado/);
  process.env.NOTION_MEMBERS_DATA_SOURCE_ID="other";
  await assert.rejects(readState(),/Estado/);
  process.env.VERCEL_ENV="preview";
  await assert.rejects(readState(),/prévia/);
});
