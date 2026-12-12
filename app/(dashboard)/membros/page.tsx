import Link from "next/link";
import { getAdminSession } from "@/lib/auth/session";
import type { Metadata } from "next";
import { DataFreshness } from "@/components/data-freshness";
import { MembersSection } from "@/components/members-section";
import { getDashboardData } from "@/lib/services/member-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Membros | LaIAMAP" };

export default async function MembersPage() {
  const { members, source } = await getDashboardData();
  return (
    <main id="main-content" className="dashboard-main">
      <DataFreshness source={source} />
      {(await getAdminSession()) && (
        <Link
          className="self-start rounded-lg bg-primary px-4 py-2 text-sm"
          href="/gestao"
        >
          Gerenciar membros e acessos
        </Link>
      )}
      <MembersSection members={members} />
    </main>
  );
}
