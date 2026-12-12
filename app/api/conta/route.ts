import { accountRequest, eligible, limit } from "@/lib/portal/signup";
import { freshState } from "@/lib/portal/directory";
import { Problem, matchesInvite } from "@/lib/portal/accounts";
import { ZodError } from "zod";
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(r: Request) {
  try {
    if (
      new URL(r.headers.get("origin") || "https://invalid.invalid").host !==
        r.headers.get("host") ||
      Number(r.headers.get("content-length")) > 4096
    )
      throw new Problem();
    await limit(r.headers.get("x-forwarded-for")?.split(",")[0] || "local");
    const input = await r.json();
    const s = await freshState();
    if (input.action === "list")
      return json({
        people: Object.values(s.users)
          .filter((p) => eligible(p) && matchesInvite(p.id, input.invite))
          .map(({ id, name }) => ({ id, name })),
      });
    return json({ message: await accountRequest(input) });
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
