import { notFound } from "next/navigation";
import { pixCode } from "@/lib/portal/finance-email";
import CopyPix from "./copy";

export const dynamic = "force-dynamic";

export default async function PixPage({ params }: { params: Promise<{ code: string }> }) {
  const key = process.env.FINANCE_PIX?.trim();
  const { code } = await params;
  // Never offer a key supplied by a URL, or replace a retired key silently.
  if (!key || !/^[0-9a-f-]{36}$/i.test(key) || code !== pixCode(key)) notFound();
  return <main className="grid min-h-dvh place-items-center p-4">
    <section className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-6">
      <p className="text-sm text-violet-400">LaIA · Diretoria de Finanças</p>
      <h1 className="text-2xl font-semibold">Chave Pix da LaIA</h1>
      <CopyPix value={key} />
      <p className="text-sm text-muted-foreground">Confira o destinatário no seu banco antes de pagar. Copiar a chave não registra pagamento.</p>
    </section>
  </main>;
}
