import { launchAttendee, attendeeResult } from "./attendee.ts";
import { unsealData } from "iron-session";
import { z } from "zod";
import { startOf, endOf } from "./attendance.ts";
import { readState, transact } from "./store.ts";
import type { Meeting, State } from "./model.ts";

const api = "https://us-west-2.recall.ai/api/v1/bot/";
const botName = "LaIA Transcrição";
const options = { redirect: "error", cache: "no-store" } as const;
const headers = (key: string) => ({Authorization: "Token " + key, "Content-Type": "application/json"});
async function keyOf(sealed: string) {
  const {recall} = await unsealData<{recall:string}>(sealed,{password: process.env.SESSION_SECRET!, ttl:0});
  if (!recall) throw Error("Conta indisponível");
  return recall;
}
export async function validateRecall(key: string) {
  const res = await fetch(api+"?limit=1", {...options, headers:headers(key),signal:AbortSignal.timeout(8000)});
  if (!res.ok || !Array.isArray((await res.json()).results)) throw Error("Chave inválida");
}
export function eligibleRoom(m: Meeting, now: number) {
  return !!(m.googleEvent && m.nativeMeet && m.monitor && !m.cancelled && !m.sample && !m.minutesSent &&
    m.link && /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(m.link) &&
    now >= startOf(m)-1800000 && now < endOf(m));
}

// Reserve the real conference, not the recurring Calendar URL. Do not replay an
// ambiguous POST after a network timeout, as that could create a second bot.
export async function joinActiveRoom(m: Meeting, token: string, signal: AbortSignal) {
  const now = Date.now();
  if (!eligibleRoom(m,now)) return;
  const code = m.link!.split("/").pop();
  const res = await fetch("https://meet.googleapis.com/v2/spaces/"+code, {
    ...options, headers:{Authorization:"Bearer "+token}, signal:AbortSignal.any([signal,AbortSignal.timeout(7000)])
  });
  if (!res.ok) throw Error("Consulta indisponível");
  const space = await res.json();
  const conference = space.activeConference?.conferenceRecord;
  if (space.meetingCode !== code || typeof conference !== "string" || !/^conferenceRecords\/[\w-]+$/.test(conference)) return;
  const state = await readState();
  const prior = state.recallJobs?.[conference];
  if (prior) {
    if (prior.meeting !== m.id || !prior.bot || m.transcriptionError) return;
    let error = "";
    if (prior.provider === "attendee" && state.attendeeKey) {
      const {status} = await attendeeResult(state.attendeeKey,prior.bot);
      if (status === "login_required") error = "Meet exige login do transcritor";
      if (status === "denied") error = "Entrada ou transcrição recusada";
      if (status === "unavailable" || status === "empty") error = "Sem áudio transcrito";
    } else if (!prior.provider && state.recallKey) {
      const response = await fetch(api+z.uuid().parse(prior.bot)+"/", {
        ...options,signal,headers:headers(await keyOf(state.recallKey))
      });
      if (!response.ok) return;
      const result = await response.json();
      const last = result.status_changes?.at(-1);
      if (last?.code === "fatal") error = /signed.in|login.required/i.test(String(last.message)+" "+String(last.sub_code))
        ? "Meet exige login do transcritor" : "Transcritor não conseguiu entrar";
    }
    if (error) await transact(s=>{
      const live=s.meetings.find(x=>x.id===m.id && x.link===m.link);
      if (live && !live.minutesSent && !live.minutesLease && s.recallJobs?.[conference]?.bot===prior.bot)
        live.minutesStatus = live.transcriptionError = error;
    });
    return;
  }
  const sealed = await transact(s => {
    const live = s.meetings.find(x=>x.id===m.id);
    if ((!s.attendeeKey && !s.recallKey) || !s.googleAgenda || !s.meetToken || !live || !eligibleRoom(live,Date.now()) ||
        live.link !== m.link || s.recallJobs?.[conference] ||
        s.meetings.some(x=>x.id!==m.id && x.link===m.link && eligibleRoom(x,now) && startOf(x)<startOf(m))) return;
    s.recallJobs ??= {};
    s.recallJobs[conference] = { meeting:m.id, at:now, provider:s.attendeeKey ? 'attendee' : undefined };
    delete live.transcriptionError;
    live.minutesStatus = "Solicitando transcrição em nuvem";
    return {attendee:s.attendeeKey, recall:s.recallKey};
  });
  if (!sealed) return;
  let bot: string | undefined, retry = false;
  try {
    if (sealed.attendee) {
      bot = await launchAttendee(sealed.attendee,m.link!);
      return;
    }
    const response = await fetch(api, {
      ...options, method:"POST", headers:headers(await keyOf(sealed.recall!)), signal:AbortSignal.timeout(12000),
      body:JSON.stringify({
        meeting_url:m.link, bot_name:botName,
        automatic_leave:{waiting_room_timeout:300},
        chat:{on_bot_join:{send_to:"everyone",message:"A LaIA está transcrevendo esta reunião com o Recall.ai para elaborar a ata. Para interromper, remova LaIA Transcrição da sala."}},
        recording_config:{
          video_mixed_mp4:null, retention:{type:"timed", hours:72},
          transcript:{provider:{recallai_streaming:{mode:"prioritize_accuracy",language_code:"pt"}}}
        }
      })
    });
    retry = response.status === 429;
    if (response.ok) bot = z.uuid().parse((await response.json()).id);
  } finally {
    await transact(s=>{
      const job = s.recallJobs?.[conference];
      if (!job || job.at!==now) return;
      if (retry) delete s.recallJobs![conference];
      else job.bot = bot;
      const live = s.meetings.find(x=>x.id===m.id && !x.cancelled && !x.sample);
      if (live) live.minutesStatus = bot ? "Transcritor solicitado · admita LaIA Transcrição no Meet" :
        "Transcritor indisponível · confira o saldo e o acesso";
    });
  }
}
export function removeAssistant(s:State, m:Meeting, sample:NonNullable<Meeting["sample"]>) {
  const job = s.recallJobs?.[sample.conference];
  if (!job || job.meeting !== m.id) return;
  sample.participants = sample.participants.filter(p => {
    if (p.label !== botName) return true;
    if (!p.user) return false;
    if (job.provider !== "attendee" || !job.bot) return true;
    return !!s.meetLinks?.[p.user] || Object.values(s.users).some(u => u.googleId === p.user);
  });
}
const segments = z.array(z.object({words:z.array(z.object({text:z.string()}))}));
export async function cloudTranscript(m:Meeting) {
  if (!m.sample || m.transcriptionError) return [];
  const s = await readState();
  const job = s.recallJobs?.[m.sample.conference];
  if (!job?.bot || job.meeting!==m.id) return [];
  if (job.provider==="attendee") return s.attendeeKey ? (await attendeeResult(s.attendeeKey,job.bot)).lines : [];
  if (!s.recallKey) return [];
  const signal = AbortSignal.timeout(15000);
  const res = await fetch(api+z.uuid().parse(job.bot)+"/",{...options,signal,headers:headers(await keyOf(s.recallKey))});
  if (!res.ok) return [];
  const data = await res.json();
  if (data.id!==job.bot || data.recordings?.length!==1) return [];
  const file = data.recordings[0].media_shortcuts?.transcript;
  if (file?.status?.code!=="done" || !file.data?.download_url) return [];
  const url = new URL(file.data.download_url);
  if (url.protocol!=="https:" || url.port || !/\.(amazonaws\.com|recall\.ai)$/.test(url.hostname)) return [];
  const download = await fetch(url,{...options,signal});
  if (!download.ok) return [];
  return segments.parse(await download.json()).map(x=>x.words.map(w=>w.text).join(" ").trim()).filter(Boolean);
}
