"use client";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";

export default function Confirmation() {
  const token = useRef("");
  const [phase, set] = useState("loading");
  async function confirmFee(explicit: boolean) {
    set("loading");
    try {
      const res = await fetch("/api/financeiro/confirmar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref: token.current, explicit }),
      });
      if (res.ok) set((await res.json()).confirmed ? "done" : "used");
      else if (res.status === 401) set("ask");
      else if (res.status === 403) set("invalid");
      else set("error");
    } catch {
      set("error");
    }
  }
  useEffect(() => {
    if (token.current) return;
    token.current = location.hash.slice(1);
    history.replaceState(null, "", "/contribuicao");
    if (token.current === "previa") {
      set("preview");
      return;
    }
    if (!token.current) {
      set("invalid");
      return;
    }
    void confirmFee(false);
  }, []);
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <section className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-6">
        <p className="text-sm text-violet-300">
          LaIA · Sustentabilidade financeira
        </p>
        <h1 role="status" className="text-xl font-semibold">
          {
            (
              {
                preview: "Prévia do lembrete. Nenhum pagamento foi registrado.",
                loading: "Verificando o link…",
                done: "Pagamento informado. Obrigado!",
                used: "Esta confirmação já foi registrada.",
                ask: "Você já pagou a contribuição de R$ 3,50?",
                invalid: "Link inválido ou de outro membro.",
                error: "Não foi possível confirmar agora.",
              } as Record<string, string>
            )[phase]
          }
        </h1>
        {phase === "ask" && (
          <p>
            Referência {token.current.slice(5, 7)}/{token.current.slice(0, 4)}.
            Confirme apenas se o e-mail foi enviado para você e o Pix já foi
            feito.
          </p>
        )}
        {(phase === "ask" || phase === "error") && (
          <button
            className="rounded-xl bg-primary px-5 py-3 text-white"
            onClick={() => confirmFee(true)}
          >
            {phase === "ask" ? "Já efetuei o pagamento" : "Tentar novamente"}
          </button>
        )}
        {phase === "invalid" && (
          <p>
            Abra o link do seu próprio e-mail ou fale com a Diretoria de
            Finanças.
          </p>
        )}
        {phase === "done" && (
          <p>
            A declaração foi registrada na planilha. Envie o comprovante ao
            Diretor de Finanças.
          </p>
        )}
        <Link className="block underline" href="/">
          Ir para o LaIAMAP
        </Link>
      </section>
    </main>
  );
}
