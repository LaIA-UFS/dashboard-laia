import { useEffect, useState, useRef } from "react";
import { attendancePath } from "@/lib/portal/model";
import { useRouter } from "next/navigation";
import Image from "next/image";
import "./inbox.css";
import {
  Mail,
  ArrowLeft,
  MessageCircle,
  Trash2,
  Paperclip,
  Bell,
  Users,
} from "lucide-react";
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
                      n.key?.startsWith("freq/")
                        ? attendancePath(v.me)
                        : n.event
                          ? "/calendario?id=" + n.event
                          : n.task
                            ? "/tarefas?id=" + n.task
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
type Msg = Props["v"]["messages"][number];

function Portrait({ id, name }: { id: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  const key = id.replaceAll("-", "").toLowerCase();
  return (
    <span className="chat-photo" aria-hidden="true">
      {id === "group" ? (
        <Users size={20} />
      ) : failed || (id !== "root" && !/^[a-f0-9]{32}$/.test(key)) ? (
        initials
      ) : (
        <Image
          unoptimized
          width={46}
          height={46}
          alt=""
          src={
            id === "root"
              ? "/laia-192.png"
              : "/api/avatar?id=" + key + "&size=thumbnail"
          }
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}

function conversation(m: Msg, me: string) {
  if (m.sender !== me) return m.sender;
  const targets = Object.keys(m.recipients).sort();
  return targets.length === 1 ? targets[0] : "group:" + targets.join(",");
}
export function Inbox({ v, run, target }: Props) {
  const [open, select] = useState(() => {
    const m = v.messages.find((m) => m.id === target);
    return m ? conversation(m, v.me.id) : "";
  });
  const [compose, write] = useState<null | string>(null),
    [query, search] = useState(""),
    [unread, filter] = useState(false);
  const admin = v.me.role === "EXECUTIVE";
  const chats = new Map<string, Msg[]>();
  for (const m of v.messages) {
    const key = conversation(m, v.me.id);
    if (!chats.has(key)) chats.set(key, []);
    chats.get(key)!.push(m);
  }
  const nameOf = (id: string) =>
    v.names[id] || (id === "root" ? "LaIA" : "Integrante");
  function contact(key: string) {
    if (!key.startsWith("group:")) return { id: key, name: nameOf(key) };
    const ids = key.slice(6).split(",");
    return {
      id: "group",
      name:
        ids
          .slice(0, 2)
          .map((x) => nameOf(x).split(" ")[0])
          .join(", ") + (ids.length > 2 ? " e mais " + (ids.length - 2) : ""),
    };
  }
  const active = chats.get(open);
  const selected = contact(open);
  const list = useRef<HTMLDivElement>(null);
  const latest = active?.[0]?.id;
  const missing =
    active
      ?.filter((m) => m.recipients[v.me.id] === null)
      .slice(0, 500)
      .map((m) => m.id)
      .join(",") || "";
  useEffect(() => {
    if (missing) void run({ action: "readMessages", ids: missing.split(",") });
  }, [missing, run]);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const linked =
      target && el.querySelector<HTMLElement>('[data-linked="true"]');
    if (linked) el.scrollTop = linked.offsetTop - 10;
    else el.scrollTop = el.scrollHeight;
  }, [open, latest, target]);
  const norm = (x: string) =>
    x
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const q = norm(query.trim());
  const threads = [...chats].filter(
    ([key, items]) =>
      (!unread || items.some((m) => m.recipients[v.me.id] === null)) &&
      (!q ||
        norm(contact(key).name).includes(q) ||
        items.some((m) =>
          norm(m.subject + " " + m.body + " " + nameOf(m.sender)).includes(q),
        )),
  );
  return (
    <>
      <div className="bar">
        <h1>Mensagens</h1>
        {admin && (
          <button className="primary" onClick={() => write("")}>
            <Mail size={16} />
            Nova mensagem
          </button>
        )}
      </div>
      <div className="chat-layout" data-open={!!active}>
        <aside className="chat-rail" aria-label="Conversas">
          <div className="chat-search">
            <input
              type="search"
              aria-label="Buscar conversas"
              placeholder="Buscar pessoa ou mensagem"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <div>
              <button aria-pressed={!unread} onClick={() => filter(false)}>
                Todas
              </button>
              <button aria-pressed={unread} onClick={() => filter(true)}>
                Não lidas
              </button>
            </div>
          </div>
          <div className="chat-list">
            {!threads.length && (
              <p className="p-4 text-muted-foreground">
                {v.messages.length
                  ? "Nenhuma conversa encontrada."
                  : "Nenhuma mensagem ainda."}
              </p>
            )}
            {threads.map(([key, items]) => {
              const who = contact(key),
                last = items[0],
                count = items.filter(
                  (m) => m.recipients[v.me.id] === null,
                ).length;
              return (
                <button
                  key={key}
                  onClick={() => select(key)}
                  aria-pressed={key === open}
                >
                  <Portrait {...who} />
                  <span className="chat-preview">
                    <strong>{who.name}</strong>
                    <span>
                      {last.sender === v.me.id ? "Você · " : ""}
                      {last.subject} · {last.body}
                    </span>
                  </span>
                  <span className="chat-meta">
                    <small>{stamp(last.at).slice(0, 5)}</small>
                    {count > 0 ? (
                      <b>{count}</b>
                    ) : last.files.length > 0 ? (
                      <Paperclip size={14} />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
        {!active ? (
          <div className="chat-empty">
            <MessageCircle size={38} strokeWidth={1.4} />
            <h2>Selecione uma conversa</h2>
          </div>
        ) : (
          <section
            className="chat-pane"
            aria-label={"Conversa com " + selected.name}
          >
            <div className="chat-heading">
              <button
                aria-label="Voltar às conversas"
                onClick={() => select("")}
              >
                <ArrowLeft size={21} />
              </button>
              <Portrait key={open} {...selected} />
              <div>
                <strong>{selected.name}</strong>
                <small className="block">
                  {active.length}{" "}
                  {active.length === 1 ? "mensagem" : "mensagens"}
                  {!admin ? " · Somente leitura" : ""}
                </small>
              </div>
            </div>
            <div className="chat-history" ref={list}>
              {[...active].reverse().map((m, i, all) => {
                const mine = m.sender === v.me.id;
                const day = stamp(m.at).slice(0, 10);
                return (
                  <div key={m.id} data-linked={m.id === target}>
                    {(!i || stamp(all[i - 1].at).slice(0, 10) !== day) && (
                      <div className="chat-day">
                        <span>{day}</span>
                      </div>
                    )}
                    <div className="chat-line" data-mine={mine}>
                      <Portrait id={m.sender} name={nameOf(m.sender)} />
                      <article className="chat-bubble">
                        <div className="chat-author">{nameOf(m.sender)}</div>
                        <strong>{m.subject}</strong>
                        <p className="whitespace-pre-wrap">{m.body}</p>
                        <Docs files={m.files} />
                        <div className="chat-footer">
                          {mine && (
                            <button
                              aria-label="Excluir mensagem para todos"
                              onClick={async () => {
                                if (
                                  confirm(
                                    "Excluir esta mensagem para todos? Esta ação é permanente.",
                                  )
                                )
                                  await run({
                                    action: "deleteMessage",
                                    id: m.id,
                                  });
                              }}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                          <time dateTime={m.at}>{stamp(m.at).slice(-5)}</time>
                        </div>
                        {mine && (
                          <details>
                            <summary>
                              Leituras ·{" "}
                              {
                                Object.values(m.recipients).filter(Boolean)
                                  .length
                              }
                              /{Object.keys(m.recipients).length}
                            </summary>
                            {Object.entries(m.recipients).map(([id, at]) => (
                              <div className="bar" key={id}>
                                {nameOf(id)}
                                <small>{at ? stamp(at) : "Não lida"}</small>
                              </div>
                            ))}
                          </details>
                        )}
                      </article>
                    </div>
                  </div>
                );
              })}
            </div>
            {admin && (
              <button className="chat-write" onClick={() => write(open)}>
                <Mail size={16} />
                Escrever mensagem
              </button>
            )}
          </section>
        )}
      </div>
      {admin && compose !== null && (
        <Modal title="Nova mensagem" close={() => write(null)}>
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
                write(null);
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
              values={
                compose.startsWith("group:")
                  ? compose.slice(6).split(",")
                  : [compose]
              }
              options={v.people.filter((p) => p.status === "ACTIVE")}
            />
            <Upload />
          </Form>
        </Modal>
      )}
    </>
  );
}
