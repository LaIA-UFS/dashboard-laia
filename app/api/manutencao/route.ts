import { maintain, outageNotice } from "@/lib/portal/maintenance";
export const maxDuration = 120;
export async function GET(request: Request) {
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 401 });
  try {
    await maintain(true);
    return new Response(null, { status: 204 });
  } catch {
    if (new URL(request.url).pathname.endsWith("/repetir"))
      await outageNotice().catch(() =>
        console.warn("portal.capacity.mail.unavailable"),
      );
    return new Response(null, { status: 503 });
  }
}
