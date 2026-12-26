import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sealData } from "iron-session";
import { eligibleRoom, joinActiveRoom, removeAssistant, cloudTranscript } from "../lib/portal/recall.ts";
import { readState, transact } from "../lib/portal/store.ts";
import { sendMinutes } from "../lib/portal/minutes-job.ts";
for(const k of Object.keys(process.env)) if (/^(UPSTASH|KV_|VERCEL)/.test(k)) delete process.env[k];
Object.assign(process.env,{LAIA_DB_PATH:":memory:", SESSION_SECRET:randomUUID(), APP_URL:"https://example.invalid",
  GOOGLE_CLIENT_ID:"test",GOOGLE_CLIENT_SECRET:"test",GOOGLE_REFRESH_TOKEN:"test"});

const now=Date.now(), local=t=>new Date(t-10800000).toISOString().slice(0,16);
const [date,time]=local(now-120000).split("T");
const m={id:randomUUID(),date,time,end:local(now+3600000),title:"Teste",records:{},monitor:true,
  nativeMeet:true,link:"https://meet.google.com/abc-defg-hij",googleEvent:"example"};
test("Somente sala institucional nativa na janela da reunião",()=>{
  assert.ok(eligibleRoom(m,now));
  for(const change of [{cancelled:true},{sample:{}},{nativeMeet:false},{googleEvent:""},{link:m.link+".invalid"}])
    assert.equal(eligibleRoom({...m,...change},now),false);
  assert.equal(eligibleRoom(m,now+7200000),false);
});
test("Sala ativa sem depender de quem entrou, um bot, aviso, PDF único e sem fala persistida",async t=>{
  const bot=randomUUID(), conference="conferenceRecords/example";
  const text="A diretoria aprovou o cronograma das reuniões de janeiro.";
  const sealed=await sealData({recall:"test-key"},{password:process.env.SESSION_SECRET,ttl:0});
  await transact(s=>{s.meetings=[m];s.googleAgenda={since:now-3600000,settings:false};s.meetToken="secret";s.recallKey=sealed;});
  let open=false, bots=0, mails=0, host="untrusted.invalid";
  t.mock.method(globalThis,"fetch",async(url,req)=>{
    url=String(url);
    if(url.includes("/v2/spaces/"))return Response.json({meetingCode:"abc-defg-hij",activeConference:open?{conferenceRecord:conference}:undefined});
    if(url.includes("us-west-2.recall.ai/")){
      assert.equal(req.headers.Authorization,"Token test-key");
      if(req.method==="POST"){
        const body=JSON.parse(req.body);
        assert.equal(body.meeting_url,m.link);
        assert.equal(body.chat.on_bot_join.send_to,"everyone");
        assert.equal(body.recording_config.video_mixed_mp4,null);
        assert.equal(body.recording_config.transcript.provider.recallai_streaming.language_code,"pt");
        bots++;
        return Response.json({id:bot});
      }
      return Response.json({id:bot,recordings:[{media_shortcuts:{transcript:{status:{code:"done"},data:{download_url:"https://"+host+"/text"}}}}]});
    }
    if(url.includes("/transcripts?"))return new Response(null,{status:403});
    if(url==="https://example.s3.amazonaws.com/text"){
      assert.equal(req.headers,undefined);
      return Response.json([{words:text.split(" ").map(text=>({text}))}]);
    }
    if(url.includes("oauth2.googleapis.com"))return Response.json({access_token:"token"});
    assert.equal(url,"https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    const mime=Buffer.from(JSON.parse(req.body).raw,"base64url").toString();
    assert.match(mime,/application\/pdf/);
    assert.match(mime,/To: laia@dcomp\.ufs\.br/);
    mails++;
    return Response.json({id:"ok"});
  });
  const join=()=>joinActiveRoom(m,"access",AbortSignal.timeout(5000));
  await join();
  assert.equal(bots,0);
  open=true;
  await Promise.all([join(),join()]);
  assert.equal(bots,1);
  const sample={conference,start:now-100000,end:now-2000,participants:[{label:"LaIA Transcrição"},{label:"Visitante",key:"other"}]};
  removeAssistant(await readState(),m,sample);
  assert.equal(sample.participants.length,1);
  await transact(s=>{s.meetings[0].sample=sample;});
  assert.deepEqual(await cloudTranscript({...m,sample}),[]);
  host="example.s3.amazonaws.com";
  assert.deepEqual(await cloudTranscript({...m,sample}),[text]);
  const send=()=>sendMinutes(m.id,{secret:"secret",token:"access"});
  await Promise.all([send(),send()]);
  assert.equal(mails,1);
  const s=await readState();
  assert.ok(s.meetings[0].minutesSent);
  assert.ok(!JSON.stringify(s).includes(text));
});

test("Attendee tem prioridade, não duplica o bot e informa bloqueio de login",async t=>{
  const conference="conferenceRecords/second";
  const key=await sealData({key:"local",secret:"credential"},{password:process.env.SESSION_SECRET,ttl:0});
  await transact(s=>{
    s.attendeeKey=key;
    s.meetings=[{...m,minutesSent:undefined,sample:undefined}];
    s.meetToken="secret";s.googleAgenda={since:now-3600000,settings:false};
  });
  let attempts=0,status="pending";
  t.mock.method(globalThis,"fetch",async(url,req)=>{
    if(url.includes("/v2/spaces/"))return Response.json({meetingCode:"abc-defg-hij",activeConference:{conferenceRecord:conference}});
    assert.equal(url,"https://laia--laia-atas-gateway.us-east.modal.run");
    assert.equal(req.headers.Authorization,"Bearer local.credential");
    assert.equal(req.redirect,"error");
    const body=JSON.parse(req.body);
    if(body.link){attempts++;assert.equal(body.link,m.link);return Response.json({id:"fc-123456789"});}
    assert.equal(body.id,"fc-123456789");
    return Response.json({status,lines:["O projeto de extensão foi aprovado pela diretoria."]});
  });
  const join=()=>joinActiveRoom(m,"access",AbortSignal.timeout(5000));
  await Promise.all([join(),join()]);
  const meeting={...m,sample:{conference}};
  assert.deepEqual(await cloudTranscript(meeting),[]);
  status="done";
  assert.equal((await cloudTranscript(meeting)).length,1);
  status="login_required";
  await join();
  assert.match((await readState()).meetings[0].minutesStatus,/exige login/);
  assert.equal(attempts,1);
});

test("Validação do Modal preserva o código HTTP sem expor a resposta ou o segredo", async t=>{
  const {validateAttendee}=await import("../lib/portal/attendee.ts");
  const input={key:"test",secret:"private"};
  let status=401;
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    assert.deepEqual(JSON.parse(init.body),{action:"health"});
    assert.equal(init.headers.Authorization,"Bearer test.private");
    if(status===200)return Response.json({service:"laia-atas-v1"});
    return new Response("private",{status});
  });
  await assert.rejects(validateAttendee(input),{message:"Modal HTTP 401"});
  status=200;
  await validateAttendee(input);
});

test("Exclui o transcritor autenticado da chamada e preserva homônimos vinculados",()=>{
  const label="LaIA Transcrição";
  const sample={conference:"conf",participants:[{label,user:"robot"},{label,user:"member"},{label:"Visitante"}]};
  const state={users:{one:{googleId:"member"}},recallJobs:{conf:{meeting:"m",provider:"attendee",bot:"fc-test"}}};
  removeAssistant(state,{id:"m"},sample);
  assert.deepEqual(sample.participants,[{label,user:"member"},{label:"Visitante"}]);
});
