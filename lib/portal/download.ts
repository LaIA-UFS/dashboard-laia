import { createHmac, timingSafeEqual } from "node:crypto";
import { Problem } from "./accounts.ts";

function signature(
  sid: string,
  file: string,
  expires: string,
  download: boolean,
) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Problem();
  return createHmac("sha256", secret)
    .update(JSON.stringify(["portal-file-v1", sid, file, expires, download]))
    .digest("base64url");
}
export function fileTicket(
  sid: string,
  file: string,
  download: boolean,
  now = Date.now(),
) {
  const expires = String(now + 60000);
  const query = new URLSearchParams({
    file,
    expires,
    signature: signature(sid, file, expires, download),
  });
  if (download) query.set("download", "1");
  return query;
}
export function verifyTicket(
  sid: string,
  query: URLSearchParams,
  now = Date.now(),
) {
  const file = query.get("file"),
    expires = query.get("expires"),
    provided = query.get("signature");
  if (
    !file ||
    !expires ||
    !provided ||
    !/^\d{13}$/.test(expires) ||
    Number(expires) <= now ||
    Number(expires) > now + 60000 ||
    !/^[a-zA-Z0-9_-]{43}$/.test(provided)
  )
    throw new Problem();
  const expected = signature(sid, file, expires, query.has("download"));
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(provided)))
    throw new Problem();
}
