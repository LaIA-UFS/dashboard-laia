"use client";
import {poll} from "./polling";
import { useState, useEffect } from "react";
import { X, Copy } from "lucide-react";

export default function FinanceNotice({
  simulation = false,
}: {
  simulation?: boolean;
}) {
  const [data, setData] = useState<{ months: string[]; pix: string } | null>(
    simulation
      ? { months: ["Janeiro de 2027"], pix: "SIMULAÇÃO · NÃO FAÇA PAGAMENTO" }
      : null,
  );
  const [closed, setClosed] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (closed || simulation) return;
    const controller = new AbortController();
    let busy = false,
      last = 0;
    async function update() {
      if (busy || document.hidden || Date.now() - last < 15000) return;
      last = Date.now();
      busy = true;
      try {
        const r = await fetch("/api/financeiro", {
          cache: "no-store",
          signal: controller.signal,
        });
        const result = r.ok ? await r.json() : null;
        if (!controller.signal.aborted)
          setData(result?.months?.length ? result : null);
      } catch {
        if (!controller.signal.aborted) setData(null);
      } finally {
        busy = false;
      }
    }
    void update();
    const stop = poll(update,300000,true);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => {
      controller.abort();
      stop();
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [closed, simulation]);
  if (!data || closed) return null;
  return (
    <aside
      aria-label="Contribuição mensal"
      className="fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 max-h-[50dvh] overflow-auto rounded-2xl border border-red-400/60 bg-[#21141e] p-4 text-sm text-red-50 shadow-xl sm:left-auto sm:right-5 sm:w-96"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-red-300">Contribuição em aberto</h2>
        <button
          type="button"
          aria-label="Fechar aviso financeiro"
          className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-red-400/15"
          onClick={() => setClosed(true)}
        >
          <X size={21} />
        </button>
      </div>
      <p>
        Consta em aberto{" "}
        {(data.months.length * 3.5).toLocaleString("pt-BR", {
          style: "currency",
          currency: "BRL",
        })}{" "}
        · {data.months.join(", ")}.
      </p>
      <p className="mt-2">
        Se já pagou, confirme pelo e-mail e envie o comprovante ao Diretor de
        Finanças. Seu acesso continua normal.
      </p>
      <button
        type="button"
        className="mt-3 flex w-full items-center gap-2 rounded-lg bg-black/25 p-3 text-left"
        disabled={simulation}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(data.pix);
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}
      >
        <span className="min-w-0 flex-1">
          {simulation
            ? "Chave Pix fictícia"
            : copied
              ? "Chave copiada"
              : "Copiar chave Pix"}
          <span className="block select-all font-mono text-xs wrap-anywhere">
            {data.pix}
          </span>
        </span>
        <Copy size={16} />
      </button>
    </aside>
  );
}
