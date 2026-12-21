import type { Event } from "./google-agenda.ts";
const meet = "https://meet.googleapis.com/v2/";
const calendar = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
async function request(url: string, token: string, signal: AbortSignal, body?: object) {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]), cache: "no-store", redirect: "error",
    method: body ? "PATCH" : "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw Error("Google HTTP " + response.status);
  return response.json();
}
async function pages<T>(url: string, field: string, token: string, signal: AbortSignal) {
  const result: T[] = [], seen = new Set<string>();
  const endpoint = new URL(url);
  for (;;) {
    const data = await request(endpoint.href, token, signal);
    if (data[field] != null && !Array.isArray(data[field])) throw Error("Resposta incompleta");
    result.push(...(data[field] || []));
    if (!data.nextPageToken) return result;
    if (seen.has(data.nextPageToken) || seen.size > 250) throw Error("Paginação inválida");
    seen.add(data.nextPageToken);
    endpoint.searchParams.set("pageToken", data.nextPageToken);
  }
}
export async function listAgenda(token: string, min: number, max: number, signal: AbortSignal) {
  const params = new URLSearchParams({
    timeMin: new Date(min).toISOString(), timeMax: new Date(max).toISOString(),
    singleEvents: "true", showDeleted: "false", maxResults: "250", eventTypes: "default",
    orderBy: "startTime",
    fields: "nextPageToken,items(id,organizer(email,self),start(dateTime),end(dateTime),summary,location,description,status,eventType,hangoutLink,conferenceData(entryPoints(entryPointType,uri)),attendees(email,resource,organizer,optional))",
  });
  return pages<Event>(calendar + "?" + params, "items", token, signal);
}
export async function enableTranscription(link: string, token: string, signal: AbortSignal) {
  const code = link.split("/").pop();
  if (!code || !/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(code)) throw Error("Meet inválido");
  const space = await request(meet + "spaces/" + code, token, signal);
  const on = (s: typeof space) => s.config?.artifactConfig?.transcriptionConfig?.autoTranscriptionGeneration === "ON";
  if (on(space)) return;
  if (!/^spaces\/[\w-]+$/.test(space.name) || space.meetingCode !== code) throw Error("Sala incompatível");
  const mask = "config.artifactConfig.transcriptionConfig.autoTranscriptionGeneration";
  const result = await request(meet + space.name + "?updateMask=" + mask, token, signal, {
    name: space.name, config: { artifactConfig: { transcriptionConfig: { autoTranscriptionGeneration: "ON" } } },
  });
  if (!on(result)) throw Error("Transcrição indisponível");
}
export async function readTranscript(conference: string, token: string, signal: AbortSignal) {
  if (!/^conferenceRecords\/[\w-]+$/.test(conference)) throw Error("Conferência inválida");
  const transcripts = await pages<{ name: string; state: string }>(
    meet + conference + "/transcripts?pageSize=100", "transcripts", token, signal);
  if (!transcripts.length || transcripts.some(t => t.state !== "FILE_GENERATED")) return [];
  type Entry = { startTime: string; text: string };
  const entries: Entry[] = [];
  for (const t of transcripts) {
    if (!t.name.startsWith(conference + "/transcripts/") || !/^conferenceRecords\/[\w-]+\/transcripts\/[\w-]+$/.test(t.name))
      throw Error("Transcrição divergente");
    const rows = await pages<Entry>(meet + t.name + "/entries?pageSize=100", "transcriptEntries", token, signal);
    if (!rows.length) return [];
    entries.push(...rows);
  }
  return entries.sort((a,b) => Date.parse(a.startTime)-Date.parse(b.startTime)).map(e => e.text).filter(Boolean);
}
