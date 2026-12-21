import { handleCallback } from "@vercel/queue";
import { processMeeting } from "@/lib/portal/meet-queue";
export const maxDuration = 120;
const consume = handleCallback(processMeeting);
export async function POST(request: Request) {
  return consume(request);
}
