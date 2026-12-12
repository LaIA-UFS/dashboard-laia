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

function Summary({ v, p }: { v: View; p: Person }) {
  const s = stats(v.meetings, p.id, v.countExcused);
  return (
    <div className="box">
      <strong>Frequência · {s.rate}</strong>
      <p>
        {s.called} convocações · {s.recorded} registros · {s.pending} pendentes
      </p>
      <p>
        {s.present} presenças · {s.absent} faltas · {s.excused} justificadas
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
              {day(m.date)} · {m.title} · {m.records[p.id].status} ·{" "}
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
function AccountInvite({ code }: { code: string }) {
  const [result, setResult] = useState("");
  const url = new URL("/conta#invite=" + code, window.location.origin).href;
  return (
    <section className="box min-w-0">
      <h2>Convite para criar conta</h2>
      <p>Envie este link em particular ao integrante. Ele vale até o fim do próximo dia em UTC. Após a confirmação do e-mail, aprove a conta na Gestão.</p>
      <label>
        Link individual
        <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <button type="button" className="btn" onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setResult("Convite copiado.");
        } catch {
          setResult("Selecione o link acima e copie manualmente.");
        }
      }}>Copiar convite</button>
      {result && <small role="status">{result}</small>}
    </section>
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
      {Object.keys(v.invitations ?? {}).length > 0 && (
        <section className="box">
          <h2>Contas individuais</h2>
          <p>Abra o perfil de quem ainda não tem conta e selecione “Copiar convite”. Confirme o endereço com a pessoa antes de aprovar o cadastro.</p>
          {v.me.id === "root" && <small>O acesso coletivo da Executiva será encerrado quando todos os integrantes ativos da Executiva entrarem com suas contas individuais.</small>}
        </section>
      )}
      {v.approvals?.map((c) => (
        <section className="box" key={c.id}>
          <strong>
            {v.names[c.user]} · {c.email}
          </strong>
          <p>
            Confirme a identidade e o endereço com o integrante por outro canal
            antes de aprovar.
          </p>
          <div className="bar">
            {[true, false].map((approve) => (
              <button
                className="btn"
                key={String(approve)}
                onClick={() => {
                  if (
                    confirm(
                      (approve ? "Aprovar" : "Recusar") +
                        " " +
                        c.email +
                        " para " +
                        v.names[c.user] +
                        "?",
                    )
                  )
                    void run({ action: "approval", id: c.id, approve });
                }}
              >
                {approve ? "Aprovar conta" : "Recusar"}
              </button>
            ))}
          </div>
        </section>
      ))}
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
                  {v.invitations?.[p.id]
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
              {v.invitations?.[person.id] && (
                <AccountInvite key={person.id} code={v.invitations[person.id]} />
              )}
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
                      .filter(([k]) => k !== person.status)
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
    [adding, create] = useState(false);
  const [kind, choose] = useState("Geral");
  const range = v.meetings.filter(
    (m) =>
      (!filter.start || m.date >= filter.start) &&
      (!filter.end || m.date <= filter.end) &&
      (!filter.meeting || m.id === filter.meeting),
  );
  const byId = new Map(v.people.map((p) => [p.id, p]));
  const totals = new Map(
    v.people.map((p) => [p.id, stats(range, p.id, v.countExcused).absent]),
  );
  const list = range.flatMap((m) =>
    Object.entries(m.records).flatMap(([id, r]) => {
      const p = byId.get(id);
      if (
        !p ||
        (filter.person && filter.person !== id) ||
        (filter.status && filter.status !== r.status) ||
        (filter.team && !p.teams.includes(filter.team)) ||
        (filter.min && (totals.get(id) ?? 0) < Number(filter.min))
      )
        return [];
      return [{ m, r, p }];
    }),
  );
  return (
    <>
      <div className="bar">
        <h1>Frequência</h1>
        <button className="primary" onClick={() => create(true)}>
          <Plus size={16} />
          Nova reunião
        </button>
      </div>
      <label>
        <input
          type="checkbox"
          checked={v.countExcused}
          onChange={(e) => {
            if (confirm("Recalcular a frequência de todos os integrantes?"))
              void run({ action: "policy", count: e.target.checked });
          }}
        />{" "}
        Incluir faltas justificadas no cálculo · pendências sempre excluídas
      </label>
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
          options={[...attendance]}
        />
        <Field type="number" label="Mínimo de faltas" name="min" />
        <button type="reset" className="btn">
          Limpar
        </button>
      </form>
      {v.people
        .filter((p) => p.id === filter.person)
        .map((p) => (
          <Summary key={p.id} p={p} v={{ ...v, meetings: range }} />
        ))}
      {!list.length && <Empty>Nenhum registro de frequência encontrado.</Empty>}
      <Pages
        items={list}
        render={({ m, r, p }) => (
          <details className="box" key={m.id + p.id + r.at}>
            <summary>
              {p.name} · {r.status} · {m.title} · {day(m.date)} às {m.time}
            </summary>
            <p>
              {m.kind} {m.team} · {m.description} {m.notes}
            </p>
            <small>
              Registro de {v.names[r.actor]} · {stamp(r.at)}
            </small>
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
                options={[...attendance]}
                value={r.status}
              />
              <Field
                name="reason"
                type="area"
                label="Justificativa"
                value={r.reason}
              />
              <Field
                name="notes"
                type="area"
                label="Observações"
                value={r.notes}
              />
            </Form>
          </details>
        )}
      />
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
              options={["Geral", "Diretoria", "Seleção"]}
              value={kind}
              onChange={choose}
            />
            {kind === "Diretoria" && (
              <Pick required label="Diretoria" name="team" options={v.teams} />
            )}
            {kind === "Seleção" && (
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
    </>
  );
}
