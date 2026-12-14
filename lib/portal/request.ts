import { Problem } from "./accounts.ts";

export function verifyOrigin(request: Request, nativeForm = false) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  // Native navigation under no-referrer can omit the serialized origin.
  if (
    nativeForm &&
    origin === "null" &&
    site === "same-origin" &&
    request.headers.get("sec-fetch-mode") === "navigate"
  )
    return;
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  if ((site && site !== "same-origin") || origin !== url.protocol + "//" + host)
    throw new Problem();
}

async function bounded(request: Request, max: number, types: string[]) {
  const type = request.headers.get("content-type") || "";
  if (!types.includes(type.split(";")[0].trim().toLowerCase()))
    throw new Problem("Formato não permitido.", 415);
  const tooLarge = () => new Problem("Envio acima do limite permitido.", 413);
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > max))
    throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) throw new Problem("Envio vazio.", 400);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        void reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(new Uint8Array(value));
    }
  } finally {
    reader.releaseLock();
  }
  return new Response(new Blob(chunks), { headers: { "Content-Type": type } });
}

export async function readForm(
  request: Request,
  max: number,
  nativeForm = false,
) {
  const types = ["multipart/form-data"];
  if (nativeForm) types.push("application/x-www-form-urlencoded");
  const body = await bounded(request, max, types);
  return body.formData().catch(() => {
    throw new Problem("Formulário inválido.", 400);
  });
}
export async function readJson(request: Request) {
  const body = await bounded(request, 4096, ["application/json"]);
  const data = await body.json().catch(() => null);
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Problem("Dados inválidos.", 400);
  return data;
}
