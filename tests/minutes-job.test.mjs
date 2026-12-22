import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sendMinutes } from "../lib/portal/minutes-job.ts";
import { readState, transact } from "../lib/portal/store.ts";
import { institution } from "../lib/portal/google-agenda.ts";
for (const key of Object.keys(process.env)) if (/^(UPSTASH|KV_|VERCEL)/.test(key)) delete process.env[key];
Object.assign(process.env, { LAIA_DB_PATH:":memory:", GOOGLE_CLIENT_ID:"test", GOOGLE_CLIENT_SECRET:"test",
  GOOGLE_REFRESH_TOKEN:"test", APP_URL:"https://example.invalid" });

test("Envio único para a Liga com PDF, sem persistir a fala nem aceitar uma sessão genérica", async t=>{
  const id=randomUUID(), now=Date.now();
  const text="O cronograma interno do semestre foi aprovado por unanimidade.";
  const conference="conferenceRecords/test";
  let ready=false, emails=0;
  t.mock.method(globalThis,"fetch",async (url,request)=>{
    if(url.includes("/transcripts?")) return Response.json({transcripts:ready?[{name:conference+"/transcripts/t",state:"FILE_GENERATED"}]:[]});
    if(url.includes("/entries?")) return Response.json({transcriptEntries:[{text,startTime:new Date(now-60000).toISOString()}]});
    if(url==="https://oauth2.googleapis.com/token")return Response.json({access_token:"test"});
    assert.equal(url,"https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    const mime=Buffer.from(JSON.parse(request.body).raw,"base64url").toString();
    assert.ok(mime.includes("To: "+institution));
    assert.ok(!/^Bcc:|^Cc:/mi.test(mime));
    assert.ok(mime.includes("application/pdf"));
    assert.ok(mime.includes("JVBERi0"));
    emails++;
    return Response.json({id:"ok"});
  });
  await transact(s=>{
    s.sessions.shared={user:"root",expires:now+60000};
    s.meetToken="secret";
    s.googleAgenda={since:now-3600000,settings:true};
    s.meetings=[{id,title:"Teste",date:"2026-12-21",googleEvent:"one",records:{},
      sample:{start:now-3600000,end:now-3000,conference,participants:[]}}];
  });
  await assert.rejects(sendMinutes(id,{sid:"shared",lines:[text]}));
  const credentials={token:"test",secret:"secret"};
  assert.equal(await sendMinutes(id,credentials),false);
  assert.equal(emails,0);
  ready=true;
  await transact(s=>{delete s.meetings[0].minutesNext;});
  await Promise.all([sendMinutes(id,credentials),sendMinutes(id,credentials)]);
  assert.equal(emails,1);
  assert.equal(await sendMinutes(id,credentials),false);
  const state=await readState();
  assert.ok(state.meetings[0].minutesSent);
  assert.ok(!JSON.stringify(state).includes(text));
});

test("Presenças sem transcrição e atualização posterior, uma vez por etapa", async t => {
  const id = randomUUID(), now = Date.now(), conference = "conferenceRecords/unit";
  let ready = false;
  const messages = [];
  t.mock.method(globalThis, "fetch", async (url, req) => {
    if (url.includes("/transcripts?")) return ready
      ? Response.json({transcripts:[{name:conference+"/transcripts/t",state:"FILE_GENERATED"}]})
      : new Response(null,{status:403});
    if (url.includes("/entries?")) return Response.json({transcriptEntries:[
      {startTime:new Date(now-10000).toISOString(),text:"O projeto foi aprovado pela diretoria."}]});
    if (url === "https://oauth2.googleapis.com/token") return Response.json({access_token:"test"});
    assert.equal(url,"https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    const mime=Buffer.from(JSON.parse(req.body).raw,"base64url").toString();
    assert.ok(mime.includes("To: "+institution) && mime.includes("JVBERi0"));
    messages.push(mime);
    return Response.json({id:"ok"});
  });
  await transact(s=>{
    s.meetToken="secret";
    s.googleAgenda={since:now-3600000,settings:true};
    s.meetings=[{id,title:"Teste",date:"2026-12-21",googleEvent:"one",
      records:{a:{name:"Membro confirmado",status:"Presente"},b:{name:"AusenteTeste",status:"Pendente"}},
      resolved:{key1:"a"},sample:{start:now-3600000,end:now-3000,conference,
        participants:[{key:"key1",label:"Conta vinculada"},{key:"key2",label:"Visitante"}]}}];
  });
  const credentials={token:"test",secret:"secret"};
  const run=async()=>{
    await transact(s=>{delete s.meetings[0].minutesNext;});
    await Promise.all([sendMinutes(id,credentials),sendMinutes(id,credentials)]);
  };
  await run();
  await run();
  assert.equal(messages.length,1);
  assert.ok(messages[0].includes("presenca-"+id));
  assert.ok(messages[0].includes("Membro confirmado") && messages[0].includes("Visitante"));
  assert.ok(!messages[0].includes("AusenteTeste"));
  assert.ok(!(await readState()).meetings[0].minutesSent);
  ready=true;
  await run();
  await run();
  assert.equal(messages.length,2);
  assert.ok(messages[1].includes("ata-"+id));
  assert.ok((await readState()).meetings[0].minutesSent);
});
