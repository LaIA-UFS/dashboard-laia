import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, Paperclip, Bell } from "lucide-react";
import {
  Pages,
  Required,
  type Props,
  Field,
  Form,
  Multi,
  Modal,
  Upload,
  Docs,
  Empty,
  stamp,
} from "./common";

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
                      n.event
                        ? "/calendario?id=" + n.event
                        : n.task
                          ? "/tarefas?id=" + n.event
                            ? "/calendario?id=" + n.event
                            : n.task
                          : "/mensagens?id=" + n.message,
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
export function Inbox({ v, run, target }: Props) {
  const [open, select] = useState(target),
    [compose, write] = useState(false),
    [unread, filter] = useState(false);
  const admin = v.me.role === "EXECUTIVE";
  const [folder, set] = useState(admin ? "Todas" : "Recebidas");
  const message = v.messages.find((m) => m.id === open);
  const list = v.messages.filter(
    (m) =>
      (folder === "Todas" ||
        (folder === "Enviadas"
          ? m.sender === v.me.id
          : Object.hasOwn(m.recipients, v.me.id))) &&
      (!unread || m.recipients[v.me.id] === null),
  );
  const needsRead = message?.recipients[v.me.id] === null;
  useEffect(() => {
    if (needsRead) void run({ action: "read", id: message.id });
  }, [message?.id, needsRead, run]);
  return (
    <>
      <div className="bar">
        <h1>Mensagens</h1>
        {admin && (
          <button className="primary" onClick={() => write(true)}>
            <Mail size={16} />
            Nova mensagem
          </button>
        )}
      </div>
      <div className="bar">
        {admin && (
          <label>
            Caixa
            <select value={folder} onChange={(e) => set(e.target.value)}>
              {["Todas", "Enviadas", "Recebidas"].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          <input
            type="checkbox"
            checked={unread}
            onChange={() => filter(!unread)}
          />{" "}
          Apenas não lidas
        </label>
      </div>
      {!list.length && <Empty>Nenhuma mensagem nesta caixa.</Empty>}
      <Pages
        items={list}
        render={(m) => (
          <button
            key={m.id}
            className={"box " + (m.recipients[v.me.id] === null ? "new" : "")}
            onClick={() => select(m.id)}
          >
            <div className="bar">
              <strong>
                {m.subject}{" "}
                {!!m.files.length && <Paperclip size={15} className="inline" />}
              </strong>
              <small>{stamp(m.at)}</small>
            </div>
            <span className="line-clamp-1">{m.body}</span>
            <small>
              {v.names[m.sender]}{" "}
              {m.recipients[v.me.id] === null && " · Não lida"}
            </small>
          </button>
        )}
      />
      {message && (
        <Modal title={message.subject} close={() => select("")}>
          <small>
            {v.names[message.sender]} · {stamp(message.at)}
          </small>
          <p className="whitespace-pre-wrap">{message.body}</p>
          <Docs files={message.files} />
          {message.sender === v.me.id && (
            <button
              className="btn text-red-400"
              onClick={async () => {
                if (
                  confirm(
                    "Excluir esta mensagem para todos? Esta ação é permanente.",
                  ) &&
                  (await run({ action: "deleteMessage", id: message.id }))
                )
                  select("");
              }}
            >
              Excluir para todos
            </button>
          )}
          {message.sender === v.me.id && (
            <>
              <h2>Confirmações de leitura</h2>
              {Object.entries(message.recipients).map(([id, at]) => (
                <div className="bar" key={id}>
                  {v.names[id]}
                  <small>{at ? stamp(at) : "Não lida"}</small>
                </div>
              ))}
            </>
          )}
        </Modal>
      )}
      {compose && (
        <Modal title="Nova mensagem" close={() => write(false)}>
          <Form
            button="Enviar mensagem"
            submit={async (f) => {
              if (
                confirm("Enviar a mensagem aos destinatários selecionados?") &&
                (await run(
                  {
                    action: "send",
                    subject: f.get("subject"),
                    body: f.get("body"),
                    all: f.has("all"),
                    people: f.getAll("people"),
                    teams: f.getAll("teams"),
                  },
                  f,
                ))
              )
                write(false);
            }}
          >
            <Field label="Assunto" name="subject" required />
            <Field name="body" label="Mensagem" type="area" required />
            <p className="text-sm">
              Destinatários
              <Required /> · selecione pessoas, diretorias ou comunicado geral.
            </p>
            <label>
              <input type="checkbox" name="all" /> Comunicado geral para todos
              os integrantes ativos
            </label>
            <Multi name="teams" label="Diretorias" options={v.teams} />
            <Multi
              name="people"
              label="Destinatários individuais"
              options={v.people.filter((p) => p.status === "ACTIVE")}
            />
            <Upload />
          </Form>
        </Modal>
      )}
    </>
  );
}
