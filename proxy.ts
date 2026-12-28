import { apiPolicy, validEnvelope } from "./lib/auth/api-policy";
import { NextRequest, NextResponse } from "next/server";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const headers = { "Cache-Control": "private, no-store" };
  if (process.env.VERCEL_ENV === "preview")
    return new NextResponse(null, { status: 403, headers });
  const cookie = request.cookies.get("laia-admin-session")?.value;
  if (path.startsWith("/api/")) {
    const policy = apiPolicy(request.method, path);
    if (policy === "public-news") return NextResponse.next();
    if (policy === "deny") return new NextResponse(null, { status: 404, headers });
    if (policy === "session" && !(await validEnvelope(cookie)))
      return NextResponse.json({ error: "Entre novamente." }, { status: 401, headers });
    if (policy === "cron" && (!process.env.CRON_SECRET ||
        request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET))
      return new NextResponse(null, { status: 401, headers });
  } else if (!cookie) {
    return NextResponse.redirect(new URL("/login?next=" +
      encodeURIComponent(path + request.nextUrl.search), request.url), { headers });
  }
  const response = NextResponse.next();
  response.headers.set("Cache-Control", headers["Cache-Control"]);
  return response;
}

export const config = {
  matcher: [
    "/tarefas/:path*",
    "/desempenho/:path*",
    "/notificacoes/:path*",
    "/blog/:path*",
    "/ouvidoria/:path*",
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
