import { useState } from "react";
import { attendancePath } from "@/lib/portal/model";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { Pages, type Props, Empty, stamp } from "./common";

export function Notifications({ v, run }: Props) {
  const router = useRouter();
  const [unread, filter] = useState(false);
  const requests = (v.approvals ?? []).filter((c) => !unread || !c.read);
  const list = v.notices.filter((n) => !unread || !n.read);
  return (
    <>
      <div className="bar">
        <h1>Notificações · {v.unread} não lidas</h1>
        <button
          disabled={!v.unread}
          className="btn"
          onClick={() => run({ action: "seen" })}
        >
          Marcar todas como lidas
        </button>
      </div>
      <label>
        <input
          type="checkbox"
          checked={unread}
          onChange={() => filter(!unread)}
        />{" "}
        Apenas não lidas
      </label>
      {requests.length > 0 && (
        <h2>Solicitações de acesso · {requests.length}</h2>
      )}
      {requests.map((c) => (
        <section key={c.id} className={"box " + (c.read ? "" : "new")}>
          <div className="bar">
            <strong>{c.name}</strong>
            <span className="tag">{c.position}</span>
          </div>
          <p className="break-all">{c.email}</p>
          <small>
            E-mail confirmado. Verifique se o endereço pertence ao integrante
            antes de aceitar.
          </small>
          <div className="flex flex-wrap gap-2">
            {[true, false].map((approve) => (
              <button
                key={String(approve)}
                className={approve ? "primary" : "btn"}
                onClick={() => {
                  if (
                    confirm(
                      (approve
                        ? "Liberar o acesso de "
                        : "Recusar o pedido de ") +
                        c.name +
                        " com o e-mail " +
                        c.email +
                        "?",
                    )
                  )
                    void run({ action: "approval", id: c.id, approve });
                }}
              >
                {approve ? "Aceitar" : "Recusar"}
              </button>
            ))}
            {!c.read && (
              <button
                className="btn"
                onClick={() => run({ action: "seen", id: c.id })}
              >
                Marcar como lida
              </button>
            )}
          </div>
        </section>
      ))}
      {!requests.length && !list.length && <Empty>Nenhuma notificação.</Empty>}
      <Pages
        items={list}
        render={(n) => (
          <div className={"box " + (n.read ? "opacity-75" : "new")} key={n.id}>
            <div className="bar">
              <button
                className="flex items-center gap-3 text-left"
                onClick={async () => {
                  if (n.read || (await run({ action: "seen", id: n.id })))
                    router.push(
                      n.key?.startsWith("freq/")
                        ? attendancePath(v.me)
                        : n.event
                          ? "/calendario?id=" + n.event
                          : n.task
                            ? "/tarefas?id=" + n.task
                            : "/notificacoes",
                    );
                }}
              >
                <Bell size={16} />
                <span>
                  {n.text}
                  <small className="block">{stamp(n.at)}</small>
                </span>
              </button>
              {!n.read && (
                <button
                  className="btn"
                  onClick={() => run({ action: "seen", id: n.id })}
                >
                  Marcar como lida
                </button>
              )}
            </div>
          </div>
        )}
      />
    </>
  );
}
