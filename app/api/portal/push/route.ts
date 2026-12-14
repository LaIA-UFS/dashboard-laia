import { verifyOrigin, readJson } from "@/lib/portal/request";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { current, Problem } from "@/lib/portal/accounts";
import { transact } from "@/lib/portal/store";
const endpoint = z
  .string()
  .url()
  .max(2048)
  .refine((v) => {
    if (!URL.canParse(v)) return false;
    const url = new URL(v);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)?push\.apple\.com|([a-z0-9-]+\.)?notify\.windows\.com)$/.test(
        url.hostname,
      )
    );
  });
export async function POST(r: Request) {
  const session = await getSession();
  if (!session) return new Response(null, { status: 403 });
  let body: unknown;
  try {
    verifyOrigin(r);
    body = await readJson(r);
  } catch (e) {
    return new Response(null, {
      status: e instanceof Problem ? e.status : 400,
    });
  }
  const data = z
    .object({
      endpoint: endpoint.optional(),
      keys: z
        .object({
          auth: z.string().regex(/^[\w-]{22}$/),
          p256dh: z.string().regex(/^[\w-]{87}$/),
        })
        .optional(),
      op: z.enum(["status", "enable", "disable"]),
    })
    .safeParse(body);
  if (!data.success) return new Response(null, { status: 400 });
  const { op, endpoint: url, keys } = data.data;
  if (session.trial)
    return op === "status"
      ? Response.json({ enabled: false })
      : new Response(null, { status: 403 });
  const key = process.env.VAPID_PRIVATE_KEY && process.env.VAPID_PUBLIC_KEY;
  const sid = session.sid;
  if (op === "status")
    return Response.json({
      key,
      enabled: !!session.state.subscriptions?.some(
        (x) => x.sid === sid && x.endpoint === url,
      ),
    });
  if (!url || (op === "enable" && (!keys || !key)))
    return new Response(null, { status: 400 });
  await transact((s) => {
    const user = current(s, sid).id;
    s.subscriptions = (s.subscriptions ?? []).filter(
      (p) =>
        (op === "disable"
          ? p.sid !== sid || p.endpoint !== url
          : p.endpoint !== url && p.sid !== sid) &&
        s.sessions[p.sid]?.expires > Date.now(),
    );
    if (keys && op === "enable")
      s.subscriptions.push({ endpoint: url, keys, user, sid });
  });
  return Response.json({ enabled: op === "enable" });
}
