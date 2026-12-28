import { getSession } from "@/lib/auth/session";
import { label, outstanding, pix } from "@/lib/portal/finance";
export async function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const session = await getSession();
    if (!session || session.trial || session.user.id === "root")
      return new Response(null, { status: 403, headers });
    const periods = await outstanding(
      session.state,
      session.state.users[session.user.id],
    );
    return Response.json(
      { months: periods.map(label), pix: periods.length ? pix() : undefined },
      { headers },
    );
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
