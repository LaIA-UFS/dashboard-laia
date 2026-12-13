"use client";
import { BellRing, Download, LoaderCircle, Smartphone } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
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
    <div className={authenticated ? "device-panel" : "grid gap-1 text-sm"}>
      {mode && (
        <button
          type="button"
          className={
            authenticated
              ? "device-install"
              : "flex min-h-11 items-center justify-center gap-2 rounded-lg border border-indigo-400/25 bg-indigo-500/10 px-3 text-indigo-100 transition-colors hover:bg-indigo-500/20"
          }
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
          <Download aria-hidden="true" size={16} /> Instalar LaIAMAP
        </button>
      )}
      {status?.key && (
        <button
          className="device-alerts"
          role="switch"
          aria-checked={status.enabled}
          aria-label="Notificações neste dispositivo"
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
          {busy ? (
            <LoaderCircle
              aria-hidden="true"
              size={15}
              className="animate-spin"
            />
          ) : (
            <BellRing aria-hidden="true" size={15} />
          )}
          Notificações
          <span className="device-toggle" aria-hidden="true" />
        </button>
      )}
      <Dialog
        open={!!info}
        onOpenChange={(open) => {
          if (!open) text("");
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogTitle className="flex items-center gap-2">
            <Smartphone size={18} className="text-violet-300" />
            LaIAMAP neste dispositivo
          </DialogTitle>
          <DialogDescription>{info}</DialogDescription>
        </DialogContent>
      </Dialog>
    </div>
  );
}
