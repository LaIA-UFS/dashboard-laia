import { sendReport } from "@/lib/portal/ouvidoria";
import { verifyOrigin, readForm } from "@/lib/portal/request";
import { Problem, check } from "@/lib/portal/accounts";

export const maxDuration = 30;
export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    verifyOrigin(request);
    check(
      !request.headers.has("cookie") && !request.headers.has("authorization"),
    );
    const form = await readForm(request, 24000);
    await sendReport(Object.fromEntries(form));
    return new Response(null, { status: 204, headers });
  } catch (error) {
    return new Response(null, {
      status: error instanceof Problem ? error.status : 503,
      headers,
    });
  }
}
