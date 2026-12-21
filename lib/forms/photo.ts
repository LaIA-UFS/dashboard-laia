import sharp from "sharp";
import { ProfileNotionError } from "./notion-profile";
export async function uploadPhoto(token: string, file: File) {
  const invalid = new ProfileNotionError(
    "Envie uma foto JPEG, PNG ou WebP de até 3 MB.",
    400,
  );
  if (file.size > 3000000) throw invalid;
  const img = sharp(Buffer.from(await file.arrayBuffer()), {
    limitInputPixels: 20000000,
  });
  if (
    !["jpeg", "png", "webp"].includes(
      (
        await img.metadata().catch(() => {
          throw invalid;
        })
      ).format || "",
    )
  )
    throw invalid;
  const jpeg = await img
    .rotate()
    .resize(768, 768, { fit: "cover" })
    .jpeg({ quality: 85 })
    .toBuffer();
  const headers = {
    Authorization: "Bearer " + token,
    "Notion-Version": "2025-09-03",
  };
  const url = "https://api.notion.com/v1/file_uploads";
  const r = await fetch(url, {
    method: "POST", redirect: "error", cache: "no-store",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "single_part",
      filename: "perfil.jpg",
      content_type: "image/jpeg",
    }),
    signal: AbortSignal.timeout(10000),
  });
  const error = new ProfileNotionError(
    "Não foi possível enviar a foto ao Notion. Confira a permissão de envio de arquivos.",
    502,
  );
  if (!r.ok) throw error;
  const { id } = await r.json();
  const data = new FormData();
  data.set(
    "file",
    new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }),
    "perfil.jpg",
  );
  const sent = await fetch(url + "/" + id + "/send", {
    method: "POST", redirect: "error", cache: "no-store",
    headers,
    body: data,
    signal: AbortSignal.timeout(15000),
  });
  if (!sent.ok || (await sent.json()).status !== "uploaded") throw error;
  return {
    id: String(id),
    profile: (await sharp(jpeg).webp().toBuffer()).toString("base64"),
    thumb: (await sharp(jpeg).resize(128).webp().toBuffer()).toString("base64"),
  };
}
