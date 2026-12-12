"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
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
  const invite = params.get("invite");
  const code = action ? params.get(action) : null;
  const [people, list] = useState<{ id: string; name: string }[]>([]),
    [password, type] = useState(""),
    [show, toggle] = useState(false),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [message, done] = useState(""),
    [query, search] = useState("");
  useEffect(() => {
    if (action === "register" && invite)
      request({ action: "list", invite })
        .then((r) => {
          list(r.people);
          if (!r.people.length)
            fail("Convite inválido, expirado ou já utilizado.");
        })
        .catch((e) => fail(e.message));
  }, [action, invite]);
  const score =
    Number(password.length >= 12) +
    Number(password.length >= 16) +
    Number(new Set(password).size >= 10) +
    Number(/[^a-z0-9]/i.test(password));
  const creating = action === "reset" || action === "register";
  return (
    <main className="grid min-h-dvh place-items-center bg-grid px-4 py-8">
      <section className="w-full max-w-md rounded-3xl border bg-card p-6 shadow-xl">
        <p className="text-sm text-violet-300">LaIAMAP</p>
        {action && (
          <h1 className="my-4 text-2xl font-bold">{titles[action]}</h1>
        )}
        {action === "register" && !invite ? (
          <p>
            Para proteger os dados dos integrantes, solicite seu link individual
            à Diretoria Executiva. Abra o convite para criar sua conta.
          </p>
        ) : message ? (
          <p role="status">{message}</p>
        ) : (
          action && (
            <form
              className="grid gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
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
                        invite: invite || undefined,
                        code: code || undefined,
                      })
                    ).message,
                  );
                } catch (e) {
                  fail(e instanceof Error ? e.message : "Falha ao enviar.");
                } finally {
                  lock(false);
                }
              }}
            >
              {action === "register" && (
                <>
                  <label>
                    Buscar integrante
                    <Input
                      type="search"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                      placeholder="Digite parte do nome"
                    />
                  </label>
                  <label>
                    Nome completo
                    <Required />
                    <select
                      name="user"
                      required
                      className="mt-1 block h-11 w-full rounded-lg border bg-background px-2"
                    >
                      <option value="">Selecione seu nome</option>
                      {people
                        .filter((p) =>
                          p.name
                            .toLowerCase()
                            .includes(query.trim().toLowerCase()),
                        )
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                  </label>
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
                      minLength={12}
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
                      <div className="text-sm text-muted-foreground">
                        Use ao menos 12 caracteres, sem seu nome ou sequências
                        previsíveis.
                        <meter
                          className="block w-full"
                          min={0}
                          max={4}
                          value={score}
                          aria-label="Força da senha"
                        />
                        <span aria-live="polite">
                          {password.length < 12 || score < 2
                            ? "Fraca"
                            : score < 4
                              ? "Moderada"
                              : "Forte"}
                        </span>
                      </div>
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
              <Button className="h-11" disabled={busy}>
                {busy ? "Validando…" : titles[action]}
              </Button>
            </form>
          )
        )}
        {error && (
          <p className="mt-3 text-red-300" role="alert">
            {error}
          </p>
        )}
        <Link className="mt-5 block text-center text-violet-300" href="/login">
          Voltar ao login
        </Link>
      </section>
    </main>
  );
}
