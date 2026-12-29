import {bulkBlocked} from "./capacity.ts";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { audit, check, current, Problem } from "./accounts.ts";
import { canPublishNews } from "./model.ts";
import { readValue, transact } from "./store.ts";

const text = (max: number) => z.string().trim().min(1).max(max);
const uuid = z.string().uuid();
const fields = z.object({
  title: text(140), summary: text(340), category: text(40),
  alt: text(220), credit: text(100), byline: text(90), source: text(100),
  sourceUrl: z.string().trim().max(600).refine(value => {
    if (!value) return true;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch { return false; }
  }),
});
const entry = fields.extend({ id: uuid, revision: uuid, date: text(10) });
export type News = z.infer<typeof entry>;
const indexKey = "blog:index";
export async function newsList(): Promise<News[]> {
  return entry.array().parse(JSON.parse((await readValue(indexKey)) ?? "[]"));
}

export async function newsPart(kind: string, id: string) {
  if ((kind !== "body" && kind !== "cover") || !uuid.safeParse(id).success) return null;
  return readValue("blog:" + kind + ":" + id);
}

async function compress(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || !file.size) return null;
  check(file.size <= 4000000, "A capa deve ter até 4 MB.");
  try {
    const image = sharp(await file.arrayBuffer(), { limitInputPixels: 24000000 });
    const {format, pages} = await image.metadata();
    if (!["jpeg","png","webp"].includes(format) || (pages && pages > 1)) throw Error();
    const result = await image.rotate().resize(1440, 1100, {fit:"inside", withoutEnlargement:true})
      .webp({quality:78}).toBuffer();
    check(result.length <= 400000, "Use uma capa com resolução menor.");
    return result.toString("base64");
  } catch (error) {
    if (error instanceof Problem) throw error;
    throw new Problem("Use uma imagem estática JPG, PNG ou WebP de até 24 megapixels.", 400);
  }
}

export async function writeNews(sid: string, form: FormData) {
  const action = form.get("action");
  check(action === "publish" || action === "update" || action === "remove", "Operação inválida.");
  const cover = action === "remove" ? null : await compress(form.get("cover"));
  return transact(async (state, files) => {
    const user = current(state, sid);
    check(canPublishNews(user));
    check(!cover||!bulkBlocked(state),"Armazenamento em reserva. Tente enviar a capa mais tarde.");
    const list = await newsList();
    const id = action === "publish" ? randomUUID() : String(form.get("id"));
    const old = list.find(item => item.id === id);
    if (action !== "publish" && (!old || old.revision !== form.get("revision")))
      throw new Problem("Outra pessoa alterou esta notícia. Copie suas alterações e recarregue a página.", 409);
    const bodyKey = "blog:body:" + id;
    const coverKey = "blog:cover:" + id;
    let next: News[];
    if (action === "remove") {
      files[bodyKey] = files[coverKey] = null;
      next = list.filter(item => item.id !== id);
    } else {
      const data = fields.extend({body:text(30000)}).safeParse(Object.fromEntries(form));
      check(data.success, "Confira os campos obrigatórios e use HTTPS no link da fonte.");
      check(old || cover, "Selecione uma capa.");
      const { body, ...metadata } = data.data;
      const date = old?.date ?? new Date().toLocaleDateString("sv-SE",{timeZone:"America/Maceio"});
      const item = {...metadata, id, date, revision:randomUUID()};
      next = old ? list.map(row => row.id === id ? item : row) : [item, ...list];
      files[bodyKey] = body;
      if (cover) files[coverKey] = cover;
    }
    files[indexKey] = JSON.stringify(next);
    files["blog:version"] = randomUUID();
    audit(state,user.id,id,({publish:"Notícia publicada",update:"Notícia atualizada",remove:"Notícia retirada"})[action]);
    return next;
  });
}
