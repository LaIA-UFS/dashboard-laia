import { freshState } from "@/lib/portal/directory";
import { runFinance, applyFinanceDesign } from "@/lib/portal/finance";
export const maxDuration = 180;
export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 401, headers });
  try {
    if (process.env.VERCEL_ENV !== "production") throw Error("environment");
    if (new URL(request.url).searchParams.get("layout") === "2027")
      return Response.json(await applyFinanceDesign(), { headers });
    const result = await runFinance(await freshState());
    return Response.json(result, {
      headers,
      status: result.failed ? 503 : 200,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const reason =
      /^(?:environment|verification|occupied|capacity|header|formulas|identity|sharing|locale|roster|Sheets \d{3} (?:requests\[\d+\])?)$/.test(
        message,
      )
        ? message
        : "unavailable";
    return Response.json({ reason }, { status: 503, headers });
  }
}
