import { selectTrial } from "@/lib/auth/session";
import { Problem } from "@/lib/portal/accounts";
export async function POST(request: Request) {
  // Native forms send a null Origin under the site's no-referrer policy.
  const origin = request.headers.get("origin");
  const sameSiteForm =
    origin === "null" &&
    request.headers.get("sec-fetch-site") === "same-origin" &&
    request.headers.get("sec-fetch-mode") === "navigate";
  if (!sameSiteForm && origin !== new URL(request.url).origin)
    return new Response(null, { status: 403 });
  const role = String((await request.formData()).get("role"));
  try {
    await selectTrial(role);
  } catch (e) {
    return new Response("Não foi possível alternar a sessão.", {
      status: e instanceof Problem ? 403 : 503,
    });
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location:
        role === "EXIT" ? "/gestao" : role === "MEMBER" ? "/tarefas" : "/",
      "Cache-Control": "no-store",
    },
  });
}
