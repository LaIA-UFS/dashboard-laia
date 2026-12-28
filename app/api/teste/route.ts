import { verifyOrigin, readForm } from "@/lib/portal/request";
import { selectTrial } from "@/lib/auth/session";
import { Problem } from "@/lib/portal/accounts";
export async function POST(request: Request) {
  let role: string;
  try {
    verifyOrigin(request, true);
    role = String((await readForm(request, 4096, true)).get("role"));
    await selectTrial(role);
  } catch (e) {
    return new Response("Não foi possível alternar a sessão.", {
      status: e instanceof Problem ? e.status : 503,
    });
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location:
        role === "EXIT" ? "/gestao" : ["MEMBER","DUE","ASSOCIATE","MARKETING"].includes(role) ? "/tarefas" : "/",
      "Cache-Control": "no-store",
    },
  });
}
