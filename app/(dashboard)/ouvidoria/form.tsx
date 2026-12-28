"use client";

import { useEffect, useRef, useState } from "react";
import { ShieldCheck, LockKeyhole, Send, CheckCircle2, X } from "lucide-react";

async function access() {
  const response = await fetch("/api/ouvidoria/acesso", {
    method: "POST",
    cache: "no-store",
  });
  if (!response.ok) throw Error();
  return (await response.json()).ticket as string;
}

export default function OmbudsmanForm({
  teams,
  simulation,
  disabled,
}: {
  teams: string[];
  simulation: boolean;
  disabled: boolean;
}) {
  const [team, choose] = useState("");
  const [message, edit] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, report] = useState("");
  const [submitted, setSubmitted] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const permit = useRef<{ ticket: string; until: number } | null>(null);
  const sending = useRef(false);
  useEffect(() => {
    if (simulation || disabled) return;
    let mounted = true;
    const until = Date.now() + 540000;
    void access()
      .then((ticket) => {
        if (mounted && !sending.current) permit.current = { ticket, until };
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [simulation, disabled]);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || disabled || !message.trim()) return;
    sending.current = true;
    setBusy(true);
    report("");
    try {
      if (!simulation) {
        const cached = permit.current;
        permit.current = null;
        const data = new FormData();
        data.set(
          "ticket",
          cached && cached.until > Date.now() ? cached.ticket : await access(),
        );
        data.set("message", message.trim());
        data.set("team", team);
        const r = await fetch("/api/ouvidoria", {
          method: "POST",
          body: data,
          credentials: "omit",
          referrerPolicy: "no-referrer",
          redirect: "error",
          cache: "no-store",
        });
        if (r.status !== 204) {
          report(
            r.status === 409
              ? "Essa diretoria não está disponível. Escolha outra ou envie apenas à Executiva."
              : r.status === 429
                ? "Aguarde alguns minutos antes de tentar novamente."
                : "Não foi possível confirmar o envio. Seu texto continua aqui.",
          );
          return;
        }
      }
      setSubmitted(team);
      edit("");
      choose("");
      dialog.current?.showModal();
    } catch {
      report(
        "Não foi possível confirmar o envio. Verifique sua conexão e sua sessão.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  const input =
    "block w-full min-w-0 rounded-xl border bg-background px-3 py-3 text-base focus-visible:outline-2 focus-visible:outline-primary";
  return (
    <main id="main-content" className="dashboard-main max-w-3xl!">
      <section className="rounded-2xl border border-violet-400/25 bg-violet-400/5 p-4 sm:p-6">
        <div className="mb-3 flex items-center gap-2 text-violet-300">
          <ShieldCheck size={21} />
          <span className="text-xs font-semibold tracking-widest">
            CANAL ANÔNIMO
          </span>
        </div>
        <h1 className="text-2xl font-semibold">Ouvidoria da LaIA</h1>
        <p className="mt-2 text-sm leading-relaxed">
          Envie sugestões de melhoria ou denuncie situações de abuso ou
          negligência. A mensagem chega pelo e-mail da Liga, sem seu nome ou
          e-mail de remetente.
        </p>
        <p className="mt-2 text-sm text-violet-200">
          Para preservar seu anonimato, evite assinar ou incluir detalhes que
          identifiquem você.
        </p>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer">
            Como protegemos sua identidade
          </summary>
          <p className="mt-2">
            O LaIAMAP verifica o acesso separadamente do envio e não guarda o
            texto em seu histórico. A mensagem fica nas caixas de e-mail
            envolvidas. A hospedagem pode registrar dados técnicos de conexão,
            como IP e horário.
          </p>
        </details>
      </section>
      <form
        onSubmit={submit}
        autoComplete="off"
        className="min-w-0 space-y-5 rounded-2xl border bg-card p-4 sm:p-6"
      >
        <div>
          <h2 className="mb-2 font-medium">Quem recebe</h2>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-secondary px-3 py-3 text-sm">
            <LockKeyhole size={16} aria-hidden />
            Diretoria Executiva
            <span className="ml-auto text-xs text-violet-200">
              Sempre incluída
            </span>
          </div>
        </div>
        <label className="block space-y-2">
          <span>
            Diretor adicional{" "}
            <span className="text-sm text-muted-foreground">(opcional)</span>
          </span>
          <select
            disabled={busy}
            className={input}
            value={team}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">Somente Diretoria Executiva</option>
            {teams.map((t) => (
              <option key={t} value={t}>
                Diretor de {t}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-2">
          <span className="flex justify-between gap-2">
            Sua mensagem{" "}
            <small className="text-muted-foreground">
              {message.length}/4000
            </small>
          </span>
          <textarea
            className={input}
            value={message}
            onChange={(e) => edit(e.target.value)}
            disabled={busy}
            rows={8}
            maxLength={4000}
            required
            spellCheck={false}
            placeholder="Descreva o que aconteceu ou o que poderia melhorar…"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-rose-300">
            {error}
          </p>
        )}
        {disabled && (
          <p>Entre com uma conta individual para enviar uma mensagem.</p>
        )}
        <button
          type="submit"
          disabled={busy || disabled || !message.trim()}
          className="ml-auto flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-white disabled:opacity-50 sm:w-auto"
        >
          <Send size={17} />
          {busy
            ? "Enviando…"
            : simulation
              ? "Simular envio"
              : "Enviar mensagem anônima"}
        </button>
      </form>
      <dialog
        ref={dialog}
        aria-labelledby="sent"
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border bg-card p-6 text-foreground backdrop:bg-black/70"
      >
        <button
          aria-label="Fechar"
          className="absolute top-2 right-2 grid size-11 place-items-center"
          onClick={() => dialog.current?.close()}
        >
          <X size={19} />
        </button>
        <CheckCircle2 className="mb-3 text-emerald-300" size={30} />
        <h2 id="sent" className="text-xl font-semibold">
          {simulation
            ? "Simulação concluída. Nenhum e-mail foi enviado."
            : "Sua mensagem foi enviada com sucesso!"}
        </h2>
        <p className="mt-3 leading-relaxed">
          {simulation
            ? "Na versão real, a mensagem será analisada"
            : "Ela será analisada"}{" "}
          em breve pela Diretoria Executiva
          {submitted ? " e pelo Diretor de " + submitted : ""}. Agradecemos a
          comunicação para manter a LaIA uma entidade mais agradável para todos.
        </p>
        <button
          className="mt-5 w-full rounded-xl bg-primary p-3 font-semibold text-white"
          onClick={() => dialog.current?.close()}
        >
          Entendi
        </button>
      </dialog>
    </main>
  );
}
