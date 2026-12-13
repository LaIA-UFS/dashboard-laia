"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { MemberSelect, PasswordMeter } from "@/components/account-fields";
import Link from "next/link";
import { Required } from "@/components/portal/common";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
const titles = {
  register: "Criar conta",
  recover: "Recuperar senha",
  confirm: "Confirmar e-mail",
  reset: "Redefinir senha",
};
async function request(data: object) {
  const r = await fetch("/api/conta", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.error);
  return result;
}
function subscribe(cb: () => void) {
  window.addEventListener("hashchange", cb);
  window.addEventListener("popstate", cb);
  return () => {
    window.removeEventListener("hashchange", cb);
    window.removeEventListener("popstate", cb);
  };
}
export default function Account() {
  const url = useSyncExternalStore(
    subscribe,
    () => location.href,
    () => "",
  );
  return <AccountForm key={url} url={url} />;
}

function AccountForm({ url }: { url: string }) {
  const params = new URLSearchParams(url.split("#")[1] || "");
  const action = !url
    ? undefined
    : params.has("reset")
      ? "reset"
      : params.has("confirm")
        ? "confirm"
        : new URL(url).searchParams.has("recover")
          ? "recover"
          : "register";
  const code = action ? params.get(action) : null;
  const [selected, select] = useState("");
  const [password, type] = useState(""),
    [people, setPeople] = useState<string[]>([]),
    [directoryLoading, setDirectoryLoading] = useState(action === "register"),
    [show, toggle] = useState(false),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [message, done] = useState("");
  const creating = action === "reset" || action === "register";
  useEffect(() => {
    if (action !== "register") return;
    let active = true;
    request({ action: "directory" })
      .then((result) => {
        if (!active) return;
        setPeople(result.people);
        if (!result.people.length)
          fail("Não há integrantes elegíveis para criar uma conta.");
      })
      .catch((e) => {
        if (active)
          fail(
            e instanceof Error
              ? e.message
              : "Não foi possível carregar os integrantes.",
          );
      })
      .finally(() => {
        if (active) setDirectoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [action]);
  return (
    <main className="grid min-h-dvh place-items-center bg-grid px-3 py-3">
      <section className="w-full min-w-0 max-w-md rounded-3xl border border-white/10 bg-[linear-gradient(160deg,#1e1a32,#0d101b)] p-5 shadow-xl sm:px-7">
        <p className="text-sm text-violet-300">LaIAMAP</p>
        {action && (
          <h1 className="my-2 text-2xl font-bold">{titles[action]}</h1>
        )}
        {message ? (
          <p role="status">{message}</p>
        ) : (
          action && (
            <form
              className="grid gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                if (action === "register" && !selected) {
                  fail("Selecione seu nome na lista.");
                  return;
                }
                if (creating && f.get("password") !== f.get("repeat")) {
                  fail("As senhas não coincidem.");
                  return;
                }
                lock(true);
                fail("");
                try {
                  done(
                    (
                      await request({
                        ...Object.fromEntries(f),
                        action,
                        code: code || undefined,
                      })
                    ).message,
                  );
                  type("");
                } catch (e) {
                  fail(e instanceof Error ? e.message : "Falha ao enviar.");
                } finally {
                  lock(false);
                }
              }}
            >
              {action === "register" && (
                <>
                  <p className="text-sm text-muted-foreground">
                    Selecione seu nome e confirme o e-mail cadastrado na liga. A
                    Diretoria Executiva vai analisar sua solicitação.
                  </p>
                  <MemberSelect
                    people={people}
                    loading={directoryLoading}
                    value={selected}
                    select={select}
                  />
                </>
              )}
              {(action === "register" || action === "recover") && (
                <label>
                  E-mail pessoal
                  <Required />
                  <Input
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    maxLength={254}
                  />
                </label>
              )}
              {action !== "recover" && (
                <>
                  <label>
                    {action === "confirm"
                      ? "Senha criada no cadastro"
                      : "Senha"}
                    <Required />
                    <Input
                      name="password"
                      required
                      minLength={
                        creating || action === "confirm" ? 8 : undefined
                      }
                      maxLength={256}
                      autoComplete={
                        creating ? "new-password" : "current-password"
                      }
                      type={show ? "text" : "password"}
                      onChange={(e) => type(e.target.value)}
                    />
                  </label>
                  {creating && (
                    <>
                      <PasswordMeter password={password} name={selected} />
                      <label>
                        Confirmar senha
                        <Required />
                        <Input
                          type={show ? "text" : "password"}
                          name="repeat"
                          required
                          autoComplete="new-password"
                          maxLength={256}
                        />
                      </label>
                    </>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      onChange={(e) => toggle(e.target.checked)}
                    />{" "}
                    Mostrar senha
                  </label>
                </>
              )}
              <Button
                className="h-11"
                disabled={busy || (action === "register" && directoryLoading)}
              >
                {busy
                  ? "Validando…"
                  : action === "register"
                    ? "Solicitar acesso"
                    : titles[action]}
              </Button>
            </form>
          )
        )}
        {error && (
          <p className="mt-3 text-red-300" role="alert">
            {error}
          </p>
        )}
        <Link className="mt-3 block text-center text-violet-300" href="/login">
          Voltar ao login
        </Link>
      </section>
    </main>
  );
}
