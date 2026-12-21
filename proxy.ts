import { NextRequest, NextResponse } from "next/server";

export function proxy(request: NextRequest) {
  if (process.env.VERCEL_ENV === "preview")
    return new NextResponse("Dados institucionais indisponíveis na prévia.", {
      status: 403, headers: { "Cache-Control": "private, no-store" },
    });
  if (
    ["/api/meet/collect", "/api/meet","/api/entregas/retry", "/api/conta", "/api/entregas"].includes(
      request.nextUrl.pathname,
    )
  )
    return NextResponse.next();
  const response = !request.cookies.get("laia-admin-session")?.value
    ? request.nextUrl.pathname.startsWith("/api/")
      ? NextResponse.json({ error: "Acesso não autorizado." }, { status: 401 })
      : NextResponse.redirect(
          new URL(
            "/login?next=" +
              encodeURIComponent(
                request.nextUrl.pathname + request.nextUrl.search,
              ),
            request.url,
          ),
        )
    : NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/tarefas/:path*",
    "/desempenho/:path*",
    "/notificacoes/:path*",
    "/frequencia/:path*",
    "/gestao/:path*",
    "/",
    "/projetos/:path*",
    "/organograma/:path*",
    "/membros/:path*",
    "/perfil/:path*",
    "/calendario/:path*",
    "/api/:path*",
  ],
};
