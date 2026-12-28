import { getSession } from "@/lib/auth/session";
import { confirmPayment } from "@/lib/portal/finance";
import { check, Problem } from "@/lib/portal/accounts";
import { readJson, verifyOrigin } from "@/lib/portal/request";
export const maxDuration = 60;
export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    verifyOrigin(request);
    const { ref, explicit } = await readJson(request);
    check(typeof ref === "string" && ref.length === 72);
    const session = await getSession();
    check(!session?.trial);
    if (!session && explicit !== true)
      return new Response(null, { status: 401, headers });
    const confirmed = await confirmPayment(ref, session?.user.id);
    return Response.json({ confirmed }, { headers });
  } catch (error) {
    return new Response(null, {
      headers,
      status: error instanceof Problem ? error.status : 503,
    });
  }
}
