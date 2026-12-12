"use client";
import { useEffect, useState } from "react";
type Prompt = Event & { prompt: () => Promise<void> };
let promptEvent: Prompt | undefined;
export function Register() {
  useEffect(() => {
    if (
      !isSecureContext ||
      !document.documentElement.hasAttribute("data-installable") ||
      !("serviceWorker" in navigator)
    )
      return;
    const ready = (e: Event) => {
      e.preventDefault();
      promptEvent = e as Prompt;
      window.dispatchEvent(new Event("install-ready"));
    };
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .catch(() => {});
    window.addEventListener("beforeinstallprompt", ready);
    return () => window.removeEventListener("beforeinstallprompt", ready);
  }, []);
  return null;
}
async function subscription(op: string, sub?: PushSubscription | null) {
  const r = await fetch("/api/portal/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...sub?.toJSON() }),
  });
  if (!r.ok) throw Error();
  return r.json();
}
export function Install({
  authenticated = false,
}: {
  authenticated?: boolean;
}) {
  const [mode, set] = useState(""),
    [status, update] = useState<{ key?: string; enabled: boolean }>(),
    [info, text] = useState(""),
    [busy, lock] = useState(false);
  useEffect(() => {
    if (
      !isSecureContext ||
      !document.documentElement.hasAttribute("data-installable") ||
      !("serviceWorker" in navigator)
    )
      return;
    const detect = () => {
      const ios =
        /iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const installed =
        matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone;
      set(
        installed
          ? ""
          : promptEvent
            ? "native"
            : ios
              ? "ios"
              : /Chrome|Edg/.test(navigator.userAgent)
                ? "browser"
                : "",
      );
      if (
        authenticated &&
        (!ios || installed) &&
        "PushManager" in window &&
        "Notification" in window
      )
        navigator.serviceWorker.ready
          .then(async (sw) =>
            update(
              await subscription(
                "status",
                await sw.pushManager.getSubscription(),
              ),
            ),
          )
          .catch(() => {});
    };
    const installed = () => {
      promptEvent = undefined;
      set("");
    };
    detect();
    window.addEventListener("install-ready", detect);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("install-ready", detect);
      window.removeEventListener("appinstalled", installed);
    };
  }, [authenticated]);
  if (!mode && !status?.key && !info) return null;
  return (
    <div className="grid gap-1 px-3 py-2 text-sm">
      {mode && (
        <button
          type="button"
          className="min-h-11 rounded-lg bg-secondary px-3"
          onClick={async () => {
            if (promptEvent) {
              const ev = promptEvent;
              promptEvent = undefined;
              await ev.prompt();
              set("browser");
            } else
              text(
                mode === "ios"
                  ? "No Safari, toque em Compartilhar, Adicionar à Tela de Início e Adicionar."
                  : "No menu do navegador, escolha Instalar LaIAMAP se a opção estiver disponível.",
              );
          }}
        >
          Instalar LaIAMAP
        </button>
      )}
      {status?.key && (
        <button
          className="min-h-11"
          type="button"
          disabled={busy}
          onClick={async () => {
            lock(true);
            try {
              const permission = status.enabled
                ? "granted"
                : await Notification.requestPermission();
              if (permission !== "granted") {
                text(
                  "Permissão negada. Os avisos internos continuam disponíveis.",
                );
                return;
              }
              const sw = await navigator.serviceWorker.ready;
              let sub = await sw.pushManager.getSubscription();
              if (status.enabled) {
                await subscription("disable", sub);
                await sub?.unsubscribe();
              } else {
                sub ??= await sw.pushManager.subscribe({
                  userVisibleOnly: true,
                  applicationServerKey: status.key,
                });
                await subscription("enable", sub);
              }
              update({ ...status, enabled: !status.enabled });
              text(
                status.enabled
                  ? "Avisos desativados."
                  : "Avisos ativos nesta sessão.",
              );
            } catch {
              text(
                "Não foi possível alterar as notificações. Tente novamente.",
              );
            } finally {
              lock(false);
            }
          }}
        >
          {status.enabled ? "Desativar" : "Ativar"} avisos neste dispositivo
        </button>
      )}
      {info && <p role="status">{info}</p>}
    </div>
  );
}
