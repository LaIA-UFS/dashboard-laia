import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { day, importAgenda, institution } from "../lib/portal/google-agenda.ts";
import { enableTranscription, listAgenda, readTranscript } from "../lib/portal/google-artifacts.ts";
import { applySample } from "../lib/portal/attendance.ts";
import { calendar } from "../lib/portal/calendar.ts";
import { excerpts, minutesPdf } from "../lib/portal/minutes.ts";
import { projectView, canOpen } from "../lib/portal/access.ts";

const now = Date.parse("2026-12-22T01:00Z");
const event = { id: "evento_20261222", summary: "Reunião geral", organizer: {email: institution},
  start: {dateTime: "2026-12-22T02:00:00Z"}, end: {dateTime:"2026-12-22T03:00:00Z"},
  hangoutLink:"https://meet.google.com/abc-defg-hij", attendees:[{email:"member@example.invalid"}, {email:"externo@example.invalid"}]};
function state() {
  const u = {name:"Membro de teste", status:"ACTIVE",role:"MEMBER",since:"01/01/2025",teams:[]};
  return {users:{a:{...u,id:"a",email:"member@example.invalid",googleId:"users/a"},
    b:{...u,id:"b",googleId:"users/b"},root:{...u,id:"root",role:"EXECUTIVE"}},
    tasks:[], meetings:[], projects:[], teams:[], notices:[], audit:[], sessions:{}, jobs:[]};
}
const sync = (s, events=[event]) => importAgenda(s,events,now,now,now+90*day);
test("Recorrência, fuso do Brasil, atualização, cancelamento e reativação sem duplicar", () => {
  const s=state();
  assert.equal(sync(s),1);
  const m=s.meetings[0];
  assert.equal(m.date,"2026-12-21");
  assert.equal(m.time,"23:00");
  assert.equal(m.end,"2026-12-22T00:00");
  assert.deepEqual(Object.keys(m.records),["a"]);
  assert.equal(m.unmatched,1);
  assert.equal(calendar(s,s.users.a)[0].id,m.id);
  assert.equal(calendar(s,s.users.b).length,0);
  const president = {...s.users.a, id:"chair",role:"EXECUTIVE",position:"Presidente",teams:["Exec"]};
  assert.equal(calendar(s,president)[0].link,event.hangoutLink);
  assert.equal(projectView(s,president,"frequencia").meetings[0].id,m.id);
  assert.equal(sync(s),0);
  const next={...event,id:"segunda",start:{dateTime:"2026-12-29T02:00Z"},end:{dateTime:"2026-12-29T03:00Z"}};
  sync(s,[{...event,summary:"Alterada"},next]);
  assert.equal(s.meetings.length,2);
  assert.equal(m.title,"Alterada");
  sync(s,[next]);
  assert.equal(m.cancelled,true);
  sync(s,[event,next]);
  assert.ok(s.meetings.some(x=>x.id===m.id && !x.cancelled));
  assert.equal(s.meetings.length,2);
});
test("Ignora calendários de terceiros, lembretes e dias inteiros, preserva correções", () => {
  const s=state();
  sync(s,[{...event,organizer:{email:"outro@example.invalid"}},{...event,start:{date:"2026-12-21"}},
    {...event,summary:"Lembrete",hangoutLink:"",attendees:[]}]);
  assert.equal(s.meetings.length,0);
  sync(s,[{...event,hangoutLink:"",description:"Sala " + event.hangoutLink}]);
  const m=s.meetings[0];
  assert.equal(m.nativeMeet,false);
  assert.equal(m.link,event.hangoutLink);
  m.records.a.source="Manual";
  sync(s,[]);
  assert.ok(!m.cancelled);
  assert.equal(calendar(s,s.users.root).length,0);
});
test("Sem convidados, o Meet identifica quem entrou sem gerar faltas coletivas", () => {
  const s=state();
  sync(s,[{...event,attendees:[]}]);
  const m=s.meetings[0];
  assert.deepEqual(m.records,{});
  const sample={start:now+3600000,end:now+7200000,conference:"conferenceRecords/test",
    participants:[{key:"test",user:"users/b",label:"Membro",intervals:[[now+3600000,now+7200000]]}]};
  applySample(s,m,sample,now+7500000);
  assert.equal(m.records.b.status,"Presente");
  assert.equal(m.records.a,undefined);
});
test("Mensagens antigas e anexos ficam inacessíveis",()=>{
  const s=state();
  s.messages=[{sender:"root",files:[{id:"doc"}],recipients:{a:null}}];
  s.notices=[{user:"a",message:"m",text:"Privado"}];
  assert.throws(()=>canOpen(s,s.users.root,"doc"));
  assert.throws(()=>projectView(s,s.users.root,"mensagens"));
  assert.equal(projectView(s,s.users.a,"notificacoes").unread,0);
  assert.ok(!("messages" in projectView(s,s.users.root,"gestao")));
});
test("Google Agenda lê todas as páginas e não grava eventos", async t=>{
  const signal=AbortSignal.timeout(3000);
  let calls=0;
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    assert.equal(init.method,"GET");
    assert.equal(new URL(url).searchParams.get("singleEvents"),"true");
    return Response.json(++calls===1?{items:[event],nextPageToken:"a"}:{items:[{...event,id:"dois"}]});
  });
  assert.equal((await listAgenda("test",now,now+day,signal)).length,2);
});
test("Configuração altera apenas a transcrição e lê trechos da conferência certa",async t=>{
  const signal=AbortSignal.timeout(3000);
  const conference="conferenceRecords/test";
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    if (init.method==="PATCH") {
      assert.equal(new URL(url).searchParams.get("updateMask"),"config.artifactConfig.transcriptionConfig.autoTranscriptionGeneration");
      return Response.json(JSON.parse(init.body));
    }
    if(url.includes("/spaces/"))return Response.json({name:"spaces/unit",meetingCode:"abc-defg-hij"});
    if(url.includes("/entries"))return Response.json({transcriptEntries:[{text:"Segundo",startTime:"2026-12-21T01:00Z"},{text:"Primeiro",startTime:"2026-12-21T00:00Z"}]});
    return Response.json({transcripts:[{name:conference+"/transcripts/t",state:"FILE_GENERATED"}]});
  });
  await enableTranscription(event.hangoutLink,"test",signal);
  assert.deepEqual(await readTranscript(conference,"test",signal),["Primeiro","Segundo"]);
  await assert.rejects(readTranscript("../","test",signal));
});
test("Minuta PDF paginada preserva negações e rejeita conteúdo vazio",async ()=>{
  const s=state();sync(s);
  const quote="Não foi aprovada a proposta de mudança do cronograma.";
  assert.deepEqual(excerpts(["Boa noite.",quote,quote]),[quote]);
  await assert.rejects(minutesPdf(s.meetings[0],[]));
  const bytes=await minutesPdf(s.meetings[0],Array.from({length:30},(_,i)=>"Pauta "+i+" "+quote.repeat(8).replaceAll("."," ")));
  assert.ok((await PDFDocument.load(bytes)).getPageCount()>1);
});
