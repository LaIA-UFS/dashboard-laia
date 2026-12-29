import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import type { State } from "./model.ts";

const magic = Buffer.from("LAIAMAP01");
export type Archive = {
  at: number;
  portal: string;
  forms: string;
  entries: [string, string][];
};
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export const documentKey = (name: string) =>
  uuid.test(name) || /^blog:(body|cover):[a-f0-9-]{36}$/i.test(name);
export const portalKey = (name: string) =>
  documentKey(name) || ["state", "blog:index", "blog:version"].includes(name);
export const formKey = (name: string) =>
  /^[a-f0-9]{32}(?::(?:draft|progress))?$/.test(name);

export function referenced(s: State, index: string) {
  const refs = new Set<string>();
  for (const item of [...s.tasks, ...(s.events ?? [])])
    for (const f of item.files ?? []) refs.add(f.id);
  for (const m of s.meetings)
    for (const row of Object.values(m.records))
      for (const f of row.request?.files ?? []) refs.add(f.id);
  for (const item of JSON.parse(index)) {
    if (!uuid.test(item.id)) throw Error("Índice inválido");
    refs.add("blog:body:" + item.id);
    refs.add("blog:cover:" + item.id);
  }
  return refs;
}
export function validate(a: Archive) {
  const id = /^laia:portal:v1:([a-f0-9-]+):$/
    .exec(a.portal)?.[1]
    .replaceAll("-", "")
    .toLowerCase();
  if (
    !id ||
    !/^[a-f0-9]{32}$/.test(id) ||
    a.forms !== "laia:member-form:v1:" + id + ":" ||
    !Number.isSafeInteger(a.at)
  )
    throw Error("Origem inválida");
  const map = new Map(a.entries);
  if (map.size !== a.entries.length) throw Error("Duplicidade");
  for (const [k, v] of map) {
    if (
      typeof v !== "string" ||
      !(
        (k.startsWith(a.portal) && portalKey(k.slice(a.portal.length))) ||
        (k.startsWith(a.forms) && formKey(k.slice(a.forms.length)))
      )
    )
      throw Error("Chave inválida");
  }
  const state: State = JSON.parse(map.get(a.portal + "state") ?? "null");
  if (!state?.users?.root || !Number.isSafeInteger(state.rev))
    throw Error("Base inválida");
  const refs = referenced(state, map.get(a.portal + "blog:index") ?? "[]");
  for (const name of refs)
    if (!map.has(a.portal + name)) throw Error("Anexo ausente");
  return [...map.keys()].filter(
    (k) =>
      k.startsWith(a.portal) &&
      documentKey(k.slice(a.portal.length)) &&
      !refs.has(k.slice(a.portal.length)),
  ).length;
}

function derive(secret: string | undefined, salt: Buffer) {
  if (!secret || secret.length < 32)
    throw Error("Chave de recuperação ausente");
  return Buffer.from(hkdfSync("sha256", secret, salt, "laia/backup/v1", 32));
}
export function encryptArchive(
  a: Archive,
  secret = process.env.LAIA_BACKUP_SECRET || process.env.SESSION_SECRET,
) {
  validate(a);
  const salt = randomBytes(32),
    iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derive(secret, salt), iv);
  cipher.setAAD(magic);
  const input = Buffer.from(JSON.stringify(a));
  if (input.length > 80_000_000) throw Error("Limite de cópia");
  const body = Buffer.concat([cipher.update(gzipSync(input)), cipher.final()]);
  return Buffer.concat([magic, salt, iv, cipher.getAuthTag(), body]);
}
export function decryptArchive(
  data: Buffer,
  secret = process.env.LAIA_BACKUP_SECRET || process.env.SESSION_SECRET,
): Archive {
  if (!data.subarray(0, 9).equals(magic)) throw Error("Formato inválido");
  const d = createDecipheriv(
    "aes-256-gcm",
    derive(secret, data.subarray(9, 41)),
    data.subarray(41, 53),
  );
  d.setAAD(magic);
  d.setAuthTag(data.subarray(53, 69));
  const raw = Buffer.concat([d.update(data.subarray(69)), d.final()]);
  const a = JSON.parse(
    gunzipSync(raw, { maxOutputLength: 80_000_000 }).toString(),
  );
  validate(a);
  return a;
}
