import { calendar } from "../lib/portal/calendar.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { sealData } from "iron-session";
import { agendaSlots, recoverAgendaGrant } from "../lib/portal/meet-queue.ts";
import { calendarScope, settingsScope, institution } from "../lib/portal/google-agenda.ts";
import { readState, transact } from "../lib/portal/store.ts";
import { reconcile, scope } from "../lib/portal/meet.ts";
import { syncAgenda } from "../lib/portal/agenda-sync.ts";

for (const key of Object.keys(process.env)) if (/^(UPSTASH|KV_|VERCEL)/.test(key)) delete process.env[key];
Object.assign(process.env, {LAIA_DB_PATH:":memory:", SESSION_SECRET:"test".repeat(12),
  GOOGLE_CLIENT_ID:"test", GOOGLE_CLIENT_SECRET:"test", GOOGLE_REFRESH_TOKEN:"test"});

test("Retomada cobre a fila anterior e converge para um envio por minuto",()=>{
  const now = 181000;
  const slots = agendaSlots(now,true);
  assert.deepEqual(slots,[now,240000,300000,360000,420000]);
  for (const at of slots.slice(0,-1))
    assert.deepEqual(agendaSlots(at+900,false), [slots[slots.indexOf(at)+1]]);
  assert.deepEqual(agendaSlots(420000,false),[480000]);
});

test("Recupera autorização existente, importa, prepara sala, coleta e envia uma única ata",async t=>{
  const now=Date.now(), iso=delta=>new Date(now+delta).toISOString();
  const event={id:"evt",organizer:{email:institution},start:{dateTime:iso(-600000)},
    end:{dateTime:iso(600000)},hangoutLink:"https://meet.google.com/abc-defg-hij"};
  const name="conferenceRecords/unit";
  let mail=0, patches=0, renewals=0;
  const secret=await sealData({refresh:"dummy"},{password:process.env.SESSION_SECRET,ttl:0});
  await transact(s=>{ s.meetToken=secret; s.users.person={id:"person",name:"Teste",status:"ACTIVE",
    teams:[],googleId:"users/1",since:"01/01/2020"}; });
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    if(url.includes("oauth2.googleapis.com")) {
      assert.equal(init.body.get("grant_type"),"refresh_token");
      if (init.body.get("refresh_token")==="dummy") renewals++;
      return Response.json({access_token:"test-"+renewals,scope:[scope,calendarScope,settingsScope].join(" ")});
    }
    if(url.includes("/calendar/v3/")) return Response.json({items:[event]});
    if(init.method==="PATCH"){ patches++; return Response.json(JSON.parse(init.body)); }
    if(url.includes("/spaces/")) return Response.json({name:"spaces/unit",meetingCode:"abc-defg-hij"});
    if(url.includes("/conferenceRecords?")) return Response.json({conferenceRecords:[{name,startTime:iso(-500000),endTime:iso(-60000)}]});
    if(url.includes("/participants?")) return Response.json({participants:[{name:name+"/participants/p",signedinUser:{user:"users/1"}}]});
    if(url.includes("/participantSessions?")) return Response.json({participantSessions:[{startTime:iso(-500000),endTime:iso(-60000)}]});
    if(url.includes("/transcripts?")) return Response.json({transcripts:[{name:name+"/transcripts/t",state:"FILE_GENERATED"}]});
    if(url.includes("/entries?")) return Response.json({transcriptEntries:[{startTime:iso(-70000),text:"A diretoria aprovou o cronograma."}]});
    assert.ok(url.includes("gmail.googleapis.com"));
    mail++;
    return Response.json({id:"ok"});
  });
  await recoverAgendaGrant();
  assert.ok((await readState()).googleAgenda.settings);
  await syncAgenda();
  const [m]=(await readState()).meetings;
  assert.equal(m.transcription,"enabled");
  await reconcile(m.id,true);
  await syncAgenda();
  await syncAgenda();
  const s=await readState();
  assert.equal(s.meetings.length,1);
  assert.equal(s.meetings[0].records.person.status,"Presente");
  assert.equal(calendar(s, s.users.person).find(e => e.id === m.id)?.stage, "Realizada");
  assert.ok(s.meetings[0].minutesSent);
  assert.equal(mail,1);
  assert.equal(patches,1);
  assert.equal(s.meetToken,secret);
  assert.ok(renewals >= 4);
  assert.ok(!s.googleAgenda.error);
});
