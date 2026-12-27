import { newsList, newsPart } from "../../../lib/portal/news.ts";
import { readValue } from "../../../lib/portal/store.ts";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Cache-Control": "public, max-age=0, must-revalidate",
    "Vercel-CDN-Cache-Control": "public, s-maxage=5",
  };
  try {
    if (!params.size || (params.size === 1 && params.has("v"))) return Response.json(await newsList(), {headers});
    if (params.has("version")) return Response.json(await readValue("blog:version"), {headers});
    const kind = params.has("cover") ? "cover" : "body";
    const data = await newsPart(kind, params.get(kind) ?? "");
    if (data) return kind === "body" ? Response.json(data, {headers}) :
      new Response(new Uint8Array(Buffer.from(data,"base64")), {headers:{
        ...headers,"Content-Type":"image/webp","Vercel-CDN-Cache-Control":"public, s-maxage=60"
      }});
    return new Response(null, {status:404,headers});
  } catch {
    return new Response(null, {status:503,headers:{...headers,"Cache-Control":"no-store","Vercel-CDN-Cache-Control":"no-store"}});
  }
}
