"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import type { View } from "@/lib/portal/model";
import { Modal, Empty } from "./common";
import { Tasks } from "./tasks";
import { Inbox, Notifications } from "./inbox";
import { Management, Frequency } from "./management";
import "./portal.css";

const screens = {
  tarefas: Tasks,
  mensagens: Inbox,
  notificacoes: Notifications,
  gestao: Management,
  frequencia: Frequency,
};
export function Portal({ section }: { section: keyof typeof screens }) {
  const [v, set] = useState<View>();
  const [error, fail] = useState("");
  const [success, done] = useState("");
  const [password, show] = useState("");
  const [busy, working] = useState(false);
  const [target, focus] = useState("");
  const viewer = useRef<string | null>(null);
  const seq = useRef(0),
    locked = useRef(false);
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    try {
      const r = await fetch("/api/portal?section=" + section, {
        cache: "no-store",
      });
      if (r.status === 401) {
        location.replace("/login");
        return;
      }
      const data = await r.json();
      if (n !== seq.current) return;
      if (!r.ok) throw Error(data.error);
      if (viewer.current && viewer.current !== data.me.id) {
        location.reload();
        return;
      }
      viewer.current = data.me.id;
      set(data);
      window.dispatchEvent(
        new CustomEvent("portal-count", { detail: data.unread }),
      );
    } catch {
      fail("Não foi possível atualizar. Tente novamente.");
    }
  }, [section]);
  useEffect(() => {
    const load = () => {
      if (!locked.current) void refresh();
    };
    const init = () => {
      focus(new URLSearchParams(location.search).get("id") || "");
      load();
    };
    init();
    window.addEventListener("portal-refresh", load);
    return () => window.removeEventListener("portal-refresh", load);
  }, [refresh]);
  useEffect(() => {
    if (success) {
      const t = setTimeout(() => done(""), 3000);
      return () => clearTimeout(t);
    }
  }, [success]);
  const run = useCallback(
    async (input: Record<string, unknown>, form?: FormData) => {
      if (locked.current) return false;
      locked.current = true;
      working(true);
      fail("");
      done("");
      try {
        const body = new FormData();
        body.set("input", JSON.stringify(input));
        form?.getAll("files").forEach((f) => body.append("files", f));
        const r = await fetch("/api/portal", { method: "POST", body });
        if (r.status === 401) {
          location.replace("/login");
          return false;
        }
        const result = await r.json();
        if (!r.ok) {
          fail(result.error);
          return false;
        }
        if (result.password) show(result.password);
        else if (input.action !== "read") done("Alterações salvas.");
        await refresh();
        return true;
      } catch {
        fail("Não foi possível confirmar a operação. Atualize a página.");
        return false;
      } finally {
        working(false);
        locked.current = false;
      }
    },
    [refresh],
  );
  const Screen = screens[section];
  return (
    <main className="dashboard-main portal" id="main-content" aria-busy={busy}>
      {error && (
        <Modal title="Não foi possível concluir" close={() => fail("")}>
          <p role="alert">{error}</p>
          <button
            className="primary"
            onClick={() => {
              fail("");
              void refresh();
            }}
          >
            Atualizar
          </button>
        </Modal>
      )}
      {password && (
        <Modal title="Credencial de uso individual" close={() => show("")}>
          <p>
            Esta senha só será exibida uma vez. Entregue-a ao titular por um
            canal privado.
          </p>
          <output className="box select-all text-lg">{password}</output>
          <button className="primary" onClick={() => show("")}>
            Fechar e ocultar
          </button>
        </Modal>
      )}
      {(success || busy) && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[100] rounded-lg border bg-secondary px-4 py-3"
        >
          {busy ? "Salvando…" : success}
        </div>
      )}
      {v ? (
        <Screen v={v} run={run} target={target} />
      ) : (
        <Empty>Carregando…</Empty>
      )}
    </main>
  );
}
