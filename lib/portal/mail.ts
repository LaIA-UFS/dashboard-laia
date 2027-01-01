import { feeHtml, type Fee } from "./finance-email.ts";
import { createTransport } from "nodemailer";
import { ADMIN_EMAIL } from "../auth/credentials.ts";
export function origin() {
  const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const url = new URL(process.env.VERCEL_ENV === "production" && domain
    ? "https://" + domain
    : process.env.APP_URL || "http://localhost:3000");
  if (
    process.env.VERCEL &&
    (url.protocol !== "https:" || process.env.VERCEL_ENV !== "production")
  )
    throw Error("Domínio indisponível");
  return url.origin;
}
const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export async function deliver(
  to: string,
  subject: string,
  body: string,
  button: string,
  path: string,
  id: string,
  pdf?: { filename: string; content: Buffer },
  fee?: Fee,
) {
  if (pdf && to !== "laia@dcomp.ufs.br") throw Error("Destinatário inválido para ata");
  if (!/^[^\s@<>,;:"]+@[^\s@<>,;:"]+$/.test(to))
    throw Error("Destinatário inválido");
  const transport = createTransport({
    streamTransport: true,
    buffer: true,
    newline: "windows",
  });
  const url = origin() + path;
  const footer =
    "Atenciosamente,\nLiga Acadêmica de Inteligência Artificial — LaIA";
  const message = await transport.sendMail({
    attachments: pdf ? [{ ...pdf, contentType: "application/pdf" }] : undefined,
    from: { name: "LaIAMAP", address: ADMIN_EMAIL },
    to,
    subject: subject.replace(/[\r\n]/g, " "),
    messageId: "<" + id + "@" + ADMIN_EMAIL.split("@")[1] + ">",
    text: body + "\n\n" + button + ": " + url + "\n\n" + footer,
    html: fee ? feeHtml(fee, origin(), path) :
      '<main style="max-width:560px;margin:auto;padding:24px;background:#151425;color:#fff;font:16px/1.6 Space Grotesk,Arial,sans-serif"><strong style="color:#b7abff">LaIAMAP</strong><p>' +
      escape(body).replaceAll("\n", "<br>") +
      '</p><a style="display:inline-block;background:#623edd;padding:12px 18px;border-radius:10px;color:white" href="' +
      url +
      '">' +
      button +
      "</a><p>" +
      footer.replace("\n", "<br>") +
      "</p></main>",
  });
  return sendMime(message.message);
}

// One institutional message for both recipients. No user headers, reply-to,
// identifiers, tracking links or attachments are accepted from the form.
export async function deliverAnonymous(text: string, team: string, copy?: string) {
  if (ADMIN_EMAIL !== "laia@dcomp.ufs.br") throw Error("Remetente indisponível");
  const transport = createTransport({streamTransport:true,buffer:true,newline:"windows"});
  const body = [
    "Ouvidoria anônima da LaIA",
    "Para a Diretoria Executiva"+(team?" e o Diretor de "+team:""),
    "",
    "Relato confidencial. Preserve o anonimato de quem escreveu.",
    "",
    text,
  ].join("\n");
  const message=await transport.sendMail({
    from:{name:"Ouvidoria da LaIA",address:ADMIN_EMAIL},
    to:ADMIN_EMAIL,cc:copy,subject:"[LaIA] Ouvidoria · Mensagem anônima",
    text:body,disableFileAccess:true,disableUrlAccess:true,
  });
  return sendMime(message.message);
}

export async function sendArchive(bytes:Buffer,day:string){
 if(ADMIN_EMAIL!=="laia@dcomp.ufs.br"||!/^\d{4}-\d{2}-\d{2}$/.test(day)||bytes.subarray(0,9).toString()!=="LAIAMAP01")throw Error("Cópia não autorizada");
 const partSize=10_000_000, parts=Math.ceil(bytes.length/partSize);
 const tag=bytes.subarray(9,17).toString("hex");
 const transport=createTransport({streamTransport:true,buffer:true,newline:"windows"});
 for(let i=0;i<parts;i++){
 const name="laia-"+day+"-"+tag+"-"+(i+1)+"-de-"+parts;
 const message=await transport.sendMail({
 from:{name:"LaIAMAP",address:ADMIN_EMAIL},to:ADMIN_EMAIL,
 subject:"[LaIAMAP] Backup criptografado "+day+" ("+(i+1)+"/"+parts+") "+tag,
 text:"Cópia institucional criptografada. Guarde todas as partes desta série. Não compartilhe a chave por e-mail.",
 attachments:[{filename:name+".laia",content:bytes.subarray(i*partSize,(i+1)*partSize),contentType:"application/octet-stream"}],
 disableFileAccess:true,disableUrlAccess:true,
 });
 await sendMime(message.message);
 }
}

export class DeliveryUnknown extends Error {}

async function sendMime(bytes: unknown) {
  if(!Buffer.isBuffer(bytes))throw Error("E-mail indisponível");
  const {
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
    GOOGLE_REFRESH_TOKEN: refreshToken,
  } = process.env;
  if (!clientId || !clientSecret || !refreshToken)
    throw Error("Google Workspace indisponível");
  const auth = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!auth.ok) throw Error("Autorização do Google indisponível");
  const token = (await auth.json()).access_token;
  if (typeof token !== "string" || !token)
    throw Error("Autorização do Google indisponível");
  const response = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ raw: bytes.toString("base64url") }),
    },
  ).catch(()=>{ throw new DeliveryUnknown(); });
  if (!response.ok) {
    if (response.status >= 500 || response.status === 408) throw new DeliveryUnknown();
    throw Error("Envio indisponível");
  }
  if (!(await response.json().catch(()=>null))?.id) throw new DeliveryUnknown();
}

