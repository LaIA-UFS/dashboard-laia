import { unsealData } from "iron-session";
import { z } from "zod";

const endpoint = "https://laia--laia-atas-gateway.us-east.modal.run";
type Credentials = { key: string; secret: string };
const call = z.string().regex(/^fc-[a-zA-Z0-9_-]{8,100}$/);

export class ModalStatus extends Error {}
async function request({key,secret}: Credentials, payload: Record<string,string>) {
  if (!key || !secret) throw Error("Configuração ausente");
  const res = await fetch(endpoint, {
    headers: {Authorization:"Bearer "+key+"."+secret, "Content-Type":"application/json"},
    method:"POST", body:JSON.stringify(payload), redirect:"error", cache:"no-store",
    signal:AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    if (res.status === 401) {
      const reason = await res.text();
      if (reason.includes("missing credentials")) throw new ModalStatus("Modal não recebeu a credencial");
      if (reason.includes("invalid credentials")) throw new ModalStatus("Modal recusou a credencial");
    }
    throw new ModalStatus("Modal HTTP " + res.status);
  }
  return res.json();
}
const credentials = (sealed:string) => unsealData<Credentials>(sealed, {
  password:process.env.SESSION_SECRET!, ttl:0
});
export async function validateAttendee(input: Credentials) {
  const data = await request(input,{action:"health"}).catch(err => {
    if (err instanceof ModalStatus) throw err;
    throw new ModalStatus(err?.name === "TimeoutError" ? "Tempo de conexão esgotado" : "Falha de rede ou resposta inválida");
  });
  if (data?.service !== "laia-atas-v1") throw new ModalStatus("Serviço incompatível");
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
