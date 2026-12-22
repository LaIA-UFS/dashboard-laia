import { unsealData } from "iron-session";
import { z } from "zod";

const endpoint = "https://laia--laia-atas-gateway.us-east.modal.run";
type Credentials = { key: string; secret: string };
const call = z.string().regex(/^fc-[a-zA-Z0-9_-]{8,100}$/);

async function request({key,secret}: Credentials, payload: Record<string,string>) {
  if (!key || !secret) throw Error("Configuração ausente");
  const res = await fetch(endpoint, {
    headers: {"Modal-Key":key, "Modal-Secret":secret, "Content-Type":"application/json"},
    method:"POST", body:JSON.stringify(payload), redirect:"error", cache:"no-store",
    signal:AbortSignal.timeout(18000),
  });
  if (!res.ok) throw Error("Serviço de transcrição indisponível");
  return res.json();
}
const credentials = (sealed:string) => unsealData<Credentials>(sealed, {
  password:process.env.SESSION_SECRET!, ttl:0
});
export async function validateAttendee(input: Credentials) {
  const data = await request(input,{action:"health"});
  if (data.service !== "laia-atas-v1") throw Error("Resposta inválida");
}
export async function launchAttendee(sealed:string, link:string) {
  const data = await request(await credentials(sealed), {link});
  return call.parse(data.id);
}
export async function attendeeResult(sealed:string,id:string) {
  const data = await request(await credentials(sealed),{id:call.parse(id)});
  const status = z.enum(["done","pending","denied","login_required","empty","unavailable"]).parse(data.status);
  const lines = status==="done" ? z.array(z.string().max(5000)).max(25000).parse(data.lines) : [];
  return {status,lines};
}
