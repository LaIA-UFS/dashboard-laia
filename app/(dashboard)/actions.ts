"use server";

import { updateTag } from "next/cache";
import { requireDashboard } from "@/lib/auth/session";

export async function refreshNotionData() {
  if ((await requireDashboard()).trial) return;
  updateTag("laia-notion");
  updateTag("laia-forms");
}
