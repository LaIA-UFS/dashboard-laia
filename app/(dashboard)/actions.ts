"use server";

import { updateTag } from "next/cache";
import { requireDashboard } from "@/lib/auth/session";

export async function refreshNotionData() {
  await requireDashboard();
  updateTag("laia-notion");
  updateTag("laia-forms");
}
