import { freshState } from "@/lib/portal/directory";
import {
  runFinance,
  applyFinanceDesign,
  financeReason,
  financeAlert,
  period,
} from "@/lib/portal/finance";
export const maxDuration = 180;
export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 401, headers });
  const month = period();
  const alert = async (reason: string) => {
    console.error("finance:failure", month, reason);
    if (process.env.VERCEL_ENV === "production")
      await financeAlert(month, reason).catch(() =>
        console.error("finance:alert-failed"),
      );
  };
  try {
    if (process.env.VERCEL_ENV !== "production") throw Error("environment");
    if (new URL(request.url).searchParams.get("layout") === "2027")
      return Response.json(await applyFinanceDesign(), { headers });
    const result = await runFinance(await freshState());
    if ("busy" in result)
      return Response.json(result, { headers, status: 409 });
    console.info("finance:summary", JSON.stringify(result));
    if (result.failed)
      await alert(
        result.blocked
          ? "conferir cadastro e planilha"
          : "conferir envios pendentes",
      );
    return Response.json(result, {
      headers,
      status: result.failed ? 503 : 200,
    });
  } catch (error) {
    const reason = financeReason(error);
    await alert(reason);
    return Response.json({ reason }, { status: 503, headers });
  }
}
