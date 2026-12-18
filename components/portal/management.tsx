import {
  Overview,
  RecordTitle,
  Absence,
  AddAbsence,
  SearchBar,
  norm,
} from "./frequency-tools";
import { SlidersHorizontal, Settings2, CalendarCheck } from "lucide-react";
import { Individual, Controls, Evidence, Reports } from "./attendance";
import { defaults } from "@/lib/portal/model";
import { useState } from "react";
import Link from "next/link";
import {
  roles,
  statuses,
  stats,
  attendance,
  type Person,
  type View,
} from "@/lib/portal/model";
import {
  Pages,
  type Props,
  Field,
  Form,
  Multi,
  Pick,
  Modal,
  Empty,
  rows,
  day,
  stamp,
} from "./common";
import { Plus } from "lucide-react";

const kinds = [
  "Geral",
  "Diretoria",
  "Seleção",
  "Projeto",
  "Extraordinária",
  "Facultativa",
];
const attendanceLabel = (status: string) =>
  status === "Ausente" ? "Falta injustificada" : status;
const situations = attendance.map((id) => ({ id, name: attendanceLabel(id) }));
function Summary({ v, p }: { v: View; p: Person }) {
  const s = stats(v.meetings, p.id, v.countExcused);
  return (
    <div className="box">
      <strong>Frequência · {s.rate}</strong>
      <p>
        {s.called} convocações · {s.recorded} registros · {s.pending} pendentes
      </p>
      <p>
        {s.present} presenças · {s.absent} injustificadas · {s.excused}{" "}
        justificadas
      </p>
    </div>
  );
}
function History({ v, p }: { v: View; p: Person }) {
  const tasks = v.tasks.filter((t) => t.people.includes(p.id)),
    done = tasks.filter((t) => t.finished).length;
  const previous = v.tasks.filter(
    (t) => t.previousPeople?.includes(p.id) && !t.people.includes(p.id),
  );
  const messages = v.messages.filter((m) => Object.hasOwn(m.recipients, p.id));
  return (
    <>
      <Summary v={v} p={p} />
      <details>
        <summary>Reuniões</summary>
        {v.meetings
          .filter((m) => m.records[p.id])
          .map((m) => (
            <p key={m.id}>
              {day(m.date)} · {m.title} ·{" "}
              {attendanceLabel(m.records[p.id].status)} ·{" "}
              {m.records[p.id].reason} {m.records[p.id].notes}
            </p>
          ))}
      </details>
      <details>
        <summary>
          Tarefas · {tasks.length - done} pendentes e {done} concluídas
        </summary>
        {previous.map((t) => (
          <Link className="block" key={t.id} href={"/tarefas?id=" + t.id}>
            {t.title} · Reatribuída
          </Link>
        ))}
        {tasks.map((t) => (
          <Link className="block" key={t.id} href={"/tarefas?id=" + t.id}>
            {t.title} · {t.stage}
          </Link>
        ))}
      </details>
      <details>
        <summary>Mensagens e documentos · {messages.length}</summary>
        {messages.map((m) => (
          <Link key={m.id} className="block" href={"/mensagens?id=" + m.id}>
            {m.subject} · {stamp(m.at)} {m.files.map((f) => f.name).join(", ")}
          </Link>
        ))}
      </details>
      <details>
        <summary>Histórico administrativo</summary>
        {v.audit
          .filter((a) => a.target === p.id || a.actor === p.id)
          .map((a, i) => (
            <p key={i}>
              {stamp(a.at)} · {v.names[a.actor]} · {a.text}
            </p>
          ))}
      </details>
    </>
  );
}
export function Management({ v, run, target }: Props) {
  const [open, select] = useState(target),
    [search, find] = useState(""),
    [reason, set] = useState("");
  const person = v.people.find((p) => p.id === open);

  const close = () => {
    select("");
    set("");
  };
  const change = (op: string, label: string) => {
    if (confirm(label + " · " + person?.name + "?"))
      void run({ action: "account", id: open, op, reason });
  };
  const list = v.people.filter((p) =>
    [p.name, p.position, ...p.teams, statuses[p.status]]
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <>
      <div className="bar">
        <h1>Gestão de membros</h1>
        <form
          method="post"
          action="/api/teste"
          className="flex flex-wrap gap-2"
        >
          <button name="role" value="MEMBER" className="btn">
            Membro Teste
          </button>
          <button name="role" value="DIRECTOR" className="btn">
            Diretor Teste
          </button>
        </form>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn"
            onClick={() => {
              if (
                confirm(
                  "Sincronizar vínculos e projetos do Notion? Mudanças de acesso podem encerrar sessões.",
                )
              )
                void run({ action: "sync" });
            }}
          >
            Sincronizar Notion
          </button>
        </div>
      </div>
      <p className="box">
        Os integrantes podem solicitar acesso em “Criar conta” na tela de login.{" "}
        <Link className="underline" href="/notificacoes">
          Analisar pedidos nas notificações
        </Link>
      </p>
      <label>
        Buscar entre {v.people.length} integrantes
        <input
          value={search}
          onChange={(e) => find(e.target.value)}
          type="search"
          placeholder="Nome, cargo, diretoria ou situação"
        />
      </label>
      {!list.length && <Empty>Nenhum integrante encontrado.</Empty>}
      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        <Pages
          items={list}
          render={(p) => (
            <button key={p.id} className="box" onClick={() => select(p.id)}>
              <strong>{p.name}</strong>
              <small>
                {p.position} · {p.teams.join(", ") || "Sem diretoria"}
              </small>
              <div className="bar">
                <span className="tag">{roles[p.role]}</span>
                <span
                  className={
                    p.status === "ACTIVE" ? "text-violet-200" : "text-amber-300"
                  }
                >
                  {p.status === "ACTIVE" && p.pending
                    ? "Cadastro pendente"
                    : statuses[p.status]}
                </span>
              </div>
            </button>
          )}
        />
      </div>
      <details className="box">
        <summary>Auditoria da Executiva</summary>
        {v.audit.map((a, i) => (
          <p key={i} className="border-t py-2">
            {stamp(a.at)} · {v.names[a.actor]} · {v.names[a.target]} {a.text}
          </p>
        ))}
      </details>
      {person && (
        <Modal title={person?.name || "Novo membro"} close={close}>
          {person && (
            <>
              <p>
                {roles[person.role]} · {statuses[person.status]} ·{" "}
                {person.position} · {person.teams.join(", ")}
              </p>
              <small>
                Identificação · {person.id} · Ingresso{" "}
                {person.since || "não informado"} · {person.duty}
              </small>
              {person.id !== v.me.id && (
                <div className="box">
                  <h2>Acesso individual</h2>
                  <div className="flex flex-wrap gap-2">
                    <button
                      className="btn"
                      onClick={() =>
                        change("revoke", "Encerrar todas as sessões")
                      }
                    >
                      Revogar sessões
                    </button>
                  </div>
                  <label>
                    Motivo da decisão
                    <input
                      value={reason}
                      onChange={(e) => set(e.target.value)}
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries({
                      ACTIVE: "Reativar",
                      SUSPENDED: "Suspender",
                      BANNED: "Banir",
                    })
                      .filter(
                        ([k]) =>
                          k !== person.status && person.status !== "DETACHED",
                      )
                      .map(([k, label]) => (
                        <button
                          key={k}
                          className="btn"
                          onClick={() => change(k, label)}
                        >
                          {label}
                        </button>
                      ))}
                  </div>
                </div>
              )}
              <History v={v} p={person} />
            </>
          )}
        </Modal>
      )}
    </>
  );
}

export function Frequency({ v, run }: Props) {
  const [filter, set] = useState<Record<string, string>>({}),
    [adding, create] = useState(
      () => typeof window !== "undefined" && location.search.includes("nova=1"),
    );
  const { warning, term } = v.rules ?? defaults;
  const [kind, choose] = useState("Seleção");
  const [tab, switchTab] = useState(0),
    [quick, add] = useState(false),
    [filters, toggle] = useState(false),
    [query, search] = useState(""),
    [scope, show] = useState(0);
  const range = v.meetings.filter(
    (m) =>
      (!filter.start || m.date >= filter.start) &&
      (!filter.end || m.date <= filter.end) &&
      (!filter.kind || filter.kind === m.kind) &&
      (!filter.meeting || m.id === filter.meeting),
  );
  const byId = new Map(v.people.map((p) => [p.id, p]));
  const totals = new Map(
    v.people.map((p) => [p.id, stats(range, p.id, v.countExcused).absent]),
  );
  const accumulated = new Map(
    v.people.map((p) => [p.id, stats(v.meetings, p.id, false).absent]),
  );
  const flagged = v.people
    .filter(
      (p) =>
        (accumulated.get(p.id) ?? 0) >= warning &&
        (!filter.person || filter.person === p.id) &&
        (!filter.team || p.teams.includes(filter.team)),
    )
    .sort((a, b) => accumulated.get(b.id)! - accumulated.get(a.id)!);
  const list = [...range]
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
    .flatMap((m) =>
      Object.entries(m.records).flatMap(([id, r]) => {
        const p = byId.get(id);
        if (
          !p ||
          !norm(p.name + " " + m.title).includes(norm(query)) ||
          (filter.person && filter.person !== id) ||
          (filter.status && filter.status !== r.status) ||
          (filter.team && !(r.teams ?? p.teams).includes(filter.team)) ||
          (filter.min && (totals.get(id) ?? 0) < Number(filter.min))
        )
          return [];
        return [{ m, r, p }];
      }),
    );
  const requiredRows = list
    .filter(
      ({ m, r }) =>
        !m.optional &&
        !m.cancelled &&
        m.monitor !== false &&
        r.status !== "Não convocado",
    )
    .map(({ r }) => r);
  const visible = list.filter(
    ({ m, r }) =>
      scope === 0 ||
      (!m.cancelled &&
        m.monitor !== false &&
        (scope === 1
          ? !m.optional && ["Ausente", "Falta justificada"].includes(r.status)
          : scope === 2
            ? r.status === "Pendente"
            : r.status === "Justificativa em análise")),
  );
  return (
    <div className="freq-page">
      <div className="bar">
        <h1>Frequência</h1>
        <button
          className="freq-settings"
          aria-label="Configurações e integrações"
          onClick={() => switchTab(2)}
        >
          <Settings2 size={19} />{" "}
          {v.meetConnected ? "Meet conectado" : "Conectar Meet"}
        </button>
      </div>
      <Overview rows={requiredRows} countExcused={v.countExcused} />
      <div className="freq-actions">
        <AddAbsence open={() => add(true)} />
        <button className="btn" onClick={() => create(true)}>
          <Plus size={16} />
          Nova reunião
        </button>
      </div>
      <nav aria-label="Painéis de frequência" className="freq-nav">
        {["Histórico", "Estatísticas", "Gestão"].map((x, i) => (
          <button key={x} aria-pressed={tab === i} onClick={() => switchTab(i)}>
            {x}
          </button>
        ))}
      </nav>
      {tab !== 2 && (
        <div className="freq-search">
          <SearchBar value={query} change={search} />
          <button
            className="btn"
            aria-expanded={filters}
            onClick={() => toggle(!filters)}
          >
            <SlidersHorizontal size={16} />
            Filtros{Object.values(filter).filter(Boolean).length || ""}
          </button>
        </div>
      )}
      <div hidden={!filters || tab === 2}>
        <form
          className="filters"
          onChange={(e) =>
            set(
              Object.fromEntries(new FormData(e.currentTarget)) as Record<
                string,
                string
              >,
            )
          }
          onReset={() => set({})}
        >
          <Pick
            name="person"
            label="Integrante"
            empty="Todos"
            options={v.people}
          />
          <Pick name="team" label="Diretoria" empty="Todas" options={v.teams} />
          <Pick
            name="meeting"
            label="Reunião"
            empty="Todas"
            options={v.meetings.map((m) => ({
              id: m.id,
              name: m.title + " · " + day(m.date),
            }))}
          />
          <Field name="start" label="De" type="date" />
          <Field name="end" label="Até" type="date" />
          <Pick
            name="status"
            label="Situação"
            empty="Todas"
            options={situations}
          />
          <Pick name="kind" label="Tipo" options={kinds} empty="Todos" />
          <Field type="number" label="Mínimo de injustificadas" name="min" />
          <button type="reset" className="btn">
            Limpar
          </button>
        </form>
      </div>
      {tab === 2 && (
        <>
          {" "}
          <Controls v={v} run={run} range={range} />
          {v.me.role === "EXECUTIVE" && (
            <label>
              <input
                type="checkbox"
                checked={v.countExcused}
                onChange={(e) => {
                  if (
                    confirm("Recalcular a frequência de todos os integrantes?")
                  )
                    void run({ action: "policy", count: e.target.checked });
                }}
              />{" "}
              Incluir justificadas apenas no cálculo do percentual de presença
            </label>
          )}
        </>
      )}
      {tab === 1 && (
        <>
          <Reports list={list} countExcused={v.countExcused} />
          <details className="box">
            <summary>Alertas de frequência · {flagged.length}</summary>{" "}
            <section className="box">
              <h2>Faltas injustificadas em reuniões</h2>
              <p>
                Abra o registro do integrante, selecione “Falta injustificada” e
                salve. Pendências e faltas justificadas não contam para os
                alertas.
              </p>
              <small>
                {warning} faltas · aviso por e-mail. {term} faltas · revisão do
                primeiro termo de alerta indisciplinar. Acima de {term} ·
                possíveis medidas mais graves.
              </small>
              {flagged.length > 0 && (
                <strong>Acumulado de todo o histórico</strong>
              )}
              {flagged.map((p) => {
                const n = accumulated.get(p.id)!;
                const status = v.absenceWarnings?.[p.id];
                return (
                  <div className="grid gap-1 border-t pt-2" key={p.id}>
                    <strong>
                      {p.name} · {n} faltas
                    </strong>
                    <span
                      className={n >= term ? "text-rose-300" : "text-amber-300"}
                    >
                      {n > term
                        ? "Avaliar medidas adicionais"
                        : n === term
                          ? "Primeiro termo de alerta indisciplinar"
                          : "Acompanhar frequência"}
                    </span>
                    {n >= term && (
                      <details>
                        <summary>Minuta para revisão</summary>
                        <p>Primeiro termo de alerta indisciplinar · {p.name}</p>
                        <p>
                          Foram registradas {n} faltas injustificadas em
                          reuniões obrigatórias da LaIA. Solicitamos a
                          conferência das datas e a apresentação de eventuais
                          justificativas à Diretoria Executiva ou à DOH.
                        </p>
                        {v.meetings
                          .filter(
                            (m) =>
                              !m.optional &&
                              !m.cancelled &&
                              m.records[p.id]?.status === "Ausente",
                          )
                          .map((m) => (
                            <p key={m.id}>
                              {day(m.date)} · {m.title}
                            </p>
                          ))}
                      </details>
                    )}
                    <small>
                      {status === "sent"
                        ? "Aviso enviado"
                        : status === "pending"
                          ? "Aviso na fila de envio"
                          : status === "failed"
                            ? "Aviso não enviado. Confira o e-mail do integrante."
                            : "Sem envio registrado"}
                    </small>
                  </div>
                );
              })}
            </section>
          </details>
        </>
      )}
      {tab === 0 && (
        <>
          {" "}
          {v.me.id !== "root" && (
            <details>
              <summary>Minha frequência</summary>
              <Individual v={v} run={run} target="" />
            </details>
          )}
          <div className="freq-chips">
            {["Todos", "Faltas", "Pendentes", "Em análise"].map((x, i) => (
              <button
                key={x}
                aria-pressed={i === scope}
                onClick={() => show(i)}
              >
                {x}
              </button>
            ))}
          </div>
          {v.people
            .filter((p) => p.id === filter.person)
            .map((p) => (
              <Summary key={p.id} p={p} v={{ ...v, meetings: range }} />
            ))}
          {!visible.length && (
            <div className="freq-empty">
              <CalendarCheck size={28} />
              <strong>
                {v.meetings.length
                  ? "Nenhum registro nesta seleção"
                  : "Nenhuma reunião registrada"}
              </strong>
              <small>
                {v.meetings.length
                  ? "Altere a busca ou os filtros para ver outros registros."
                  : "Cadastre uma reunião e selecione os convocados para iniciar a chamada."}
              </small>
              {!v.meetings.length && (
                <button className="btn" onClick={() => create(true)}>
                  Cadastrar reunião
                </button>
              )}
            </div>
          )}
          <Pages
            key={scope + query + JSON.stringify(filter)}
            items={visible}
            render={({ m, r, p }) => (
              <details className="box" key={m.id + p.id + r.at}>
                <RecordTitle name={p.name} m={m} r={r} />
                <strong>
                  Faltas injustificadas acumuladas · {accumulated.get(p.id)}
                </strong>
                <p>
                  {m.kind} {m.team} · {m.description} {m.notes}
                </p>
                <small>
                  Registro de {v.names[r.actor] || r.actor} · {stamp(r.at)}
                </small>
                <Evidence {...{ v, run, m, r, person: p.id }} admin />
                {p.id !== v.me.id &&
                  !m.cancelled &&
                  m.monitor !== false &&
                  r.status !== "Justificativa em análise" && (
                    <Form
                      submit={(f) =>
                        run({
                          ...Object.fromEntries(f),
                          action: "attendance",
                          id: m.id,
                          person: p.id,
                        })
                      }
                    >
                      <Pick
                        required
                        label="Frequência"
                        name="status"
                        options={situations.filter(
                          (o) =>
                            o.id !== "Justificativa em análise" &&
                            (!m.optional || o.id !== "Ausente"),
                        )}
                        value={r.status}
                      />
                      <Field
                        name="reason"
                        type="area"
                        label="Motivo da alteração"
                        required
                      />
                      <Field
                        name="notes"
                        type="area"
                        label="Observações"
                        value={r.notes}
                      />
                    </Form>
                  )}
              </details>
            )}
          />
        </>
      )}
      {quick && (
        <Absence
          v={v}
          run={run}
          close={() => add(false)}
          create={() => create(true)}
        />
      )}
      {adding && (
        <Modal title="Nova reunião" close={() => create(false)}>
          <Form
            button="Cadastrar reunião"
            submit={async (f) => {
              if (
                await run({
                  team: "",
                  ...Object.fromEntries(f),
                  action: "meeting",
                  monitor: f.has("monitor"),
                  optional: f.has("optional"),
                  link: String(f.get("link") || "")
                    .trim()
                    .split("?")[0],
                  people: f.getAll("people"),
                })
              )
                create(false);
            }}
          >
            <Field name="title" label="Título" required />
            <Field name="description" label="Descrição" type="area" />
            <div className={rows}>
              <Field name="date" label="Data" type="date" required />
              <Field name="time" label="Horário" type="time" required />
            </div>
            <Pick
              required
              label="Participação"
              name="kind"
              options={kinds}
              value={kind}
              onChange={choose}
            />
            {kind === "Geral" && (
              <p>Todos os integrantes ativos serão convocados.</p>
            )}
            {kind === "Diretoria" && (
              <Pick required label="Diretoria" name="team" options={v.teams} />
            )}
            <Field
              name="end"
              type="datetime-local"
              label="Término (Brasília)"
              required
            />
            <Field
              name="link"
              label="Link existente do Google Meet (opcional)"
              type="url"
            />
            <small>
              Sem link, a chamada é manual. Para coleta automática, use um Meet
              organizado pela conta institucional.
            </small>
            <label>
              <input type="checkbox" name="monitor" defaultChecked /> Acompanhar
              frequência
            </label>
            <label>
              <input type="checkbox" name="optional" /> Participação facultativa
            </label>
            {kind === "Projeto" && (
              <Pick
                required
                name="project"
                label="Projeto"
                options={v.projects}
              />
            )}
            {!["Diretoria", "Geral"].includes(kind) && (
              <Multi
                required
                name="people"
                label="Participantes"
                options={v.people.filter((p) => p.status === "ACTIVE")}
              />
            )}
            <Field name="notes" label="Observações" type="area" />
          </Form>
        </Modal>
      )}
    </div>
  );
}
