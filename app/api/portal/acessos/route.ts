import { getSession } from "@/lib/auth/session";
import { exportAccess } from "@/lib/portal/export";
import { Problem } from "@/lib/portal/accounts";

export async function POST(request: Request) {
  const session = await getSession();
  const origin = request.headers.get("origin");
  if (
    !origin ||
    new URL(origin).host !== request.headers.get("host") ||
    session?.user.id !== "root"
  )
    return new Response("Acesso restrito.", { status: 403 });
  try {
    const bytes = await exportAccess(session.sid);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="LaIAMAP_Acessos.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return new Response(
      e instanceof Problem ? e.message : "Falha ao gerar o PDF.",
      {
        status: e instanceof Problem ? e.status : 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      },
    );
  }
}
