"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import type { View } from "@/lib/portal/model";
import { Modal, Empty } from "./common";
import dynamic from "next/dynamic";
import "./portal.css";
const loading = () => <Empty>Carregando…</Empty>;
const screens = {
  tarefas: dynamic(() => import("./tasks").then((m) => m.Tasks), { loading }),
  mensagens: dynamic(() => import("./inbox").then((m) => m.Inbox), { loading }),
  notificacoes: dynamic(() => import("./inbox").then((m) => m.Notifications), {
    loading,
  }),
  gestao: dynamic(() => import("./management").then((m) => m.Management), {
    loading,
  }),
  frequencia: dynamic(() => import("./management").then((m) => m.Frequency), {
    loading,
  }),
};
export function Portal({ section }: { section: keyof typeof screens }) {
  const [v, set] = useState<View>();
  const [error, fail] = useState("");
  const [success, done] = useState("");
  const [password, show] = useState("");
  const [busy, working] = useState(false);
  const [target, focus] = useState("");
  const etag = useRef("");
  const pending = useRef(false);
  const viewer = useRef<string | null>(null);
  const seq = useRef(0),
    locked = useRef(false);
  const refresh = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    const n = ++seq.current;
    try {
      const r = await fetch("/api/portal?section=" + section, {
        cache: "no-store",
        headers: etag.current ? { "If-None-Match": etag.current } : {},
      });
      if (r.status === 304) return;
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
      etag.current = r.headers.get("ETag") || "";
      viewer.current = data.me.id;
      set(data);
      window.dispatchEvent(
        new CustomEvent("portal-count", { detail: data.unread }),
      );
    } catch {
      fail("Não foi possível atualizar. Tente novamente.");
    } finally {
      pending.current = false;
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
