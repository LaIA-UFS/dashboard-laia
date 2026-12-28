import { getSession } from "@/lib/auth/session";
import { issuePermit } from "@/lib/portal/ouvidoria";
import { verifyOrigin } from "@/lib/portal/request";

export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    verifyOrigin(request);
    const session = await getSession();
    if (!session || session.trial)
      return new Response(null, { status: 403, headers });
    return Response.json(
      {
        ticket: await issuePermit(
          session.user,
          session.state.sessions[session.sid].expires,
        ),
      },
      { headers },
    );
  } catch {
    return new Response(null, { status: 403, headers });
  }
}
