import { verifyOrigin, readJson } from "@/lib/portal/request";
import { after } from "next/server";
import { publicRequest, limit } from "@/lib/portal/signup";
import { freshState } from "@/lib/portal/directory";
import { Problem } from "@/lib/portal/accounts";
import { ZodError } from "zod";
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(r: Request) {
  try {
    verifyOrigin(r);
    await limit(r.headers.get("x-forwarded-for")?.split(",")[0] || "local");
    const input = await readJson(r);
    if (input.action === "directory") return json({ error: "Ação inválida." }, 400);
    await freshState();
    return json({ message: await publicRequest(input, after) });
  } catch (e) {
    return json(
      {
        error:
          e instanceof Problem
            ? e.message
            : e instanceof ZodError
              ? "Confira os campos informados."
              : "Não foi possível validar a solicitação. Tente novamente.",
      },
      e instanceof Problem ? e.status : e instanceof ZodError ? 400 : 503,
    );
  }
}
