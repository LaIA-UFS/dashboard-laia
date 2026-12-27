import { getSession } from "@/lib/auth/session";
import { Problem, check } from "@/lib/portal/accounts";
import { canPublishNews } from "@/lib/portal/model";
import { writeNews } from "@/lib/portal/news";
import { readForm, verifyOrigin } from "@/lib/portal/request";

export async function POST(request: Request) {
  const headers = {"Cache-Control":"private, no-store"};
  try {
    verifyOrigin(request);
    const session = await getSession();
    check(session && !session.trial && canPublishNews(session.user));
    return Response.json(await writeNews(session.sid, await readForm(request, 4120000)), {headers});
  } catch (e) {
    const error = e instanceof Problem ? e : new Problem("Não foi possível salvar a notícia.",503);
    return Response.json({error:error.message},{status:error.status,headers});
  }
}
