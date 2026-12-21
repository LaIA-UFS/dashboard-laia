import { LocalMinutes } from "./local-minutes";
import { AttendanceCharts } from "./attendance-charts";
import { Overview, RecordTitle } from "./frequency-tools";
import { GoogleResult } from "./google-result";
import { useState } from "react";
import {
  defaults,
  stats,
  type Meeting,
  type RecordRow,
  type Person,
} from "@/lib/portal/model";
import {
  Pages,
  day,
  stamp,
  Docs,
  Field,
  Form,
  Multi,
  Pick,
  Upload,
  type Props,
} from "./common";
type Base = Pick<Props, "v" | "run">;
type Entry = { m: Meeting; r: RecordRow; p: Person };
const when = (t?: number) => (t ? stamp(new Date(t).toISOString()) : "—");
const minutes = (t?: number) =>
  t == null
    ? "—"
    : Math.floor(t / 60000) + " min " + Math.floor((t / 1000) % 60) + " s";
const label = (r: RecordRow) =>
  r.status === "Ausente" ? "Falta injustificada" : r.status;
const reason = <Field required name="reason" label="Motivo" />;
export function Evidence({
  v,
  run,
  m,
  r,
  person,
  admin,
}: Base & { m: Meeting; r: RecordRow; person: string; admin?: boolean }) {
  const q = r.request;
  return (
    <>
      {r.duration != null && (
        <div>
          <p>
            Entrada {when(r.first)} · Saída {when(r.last)}
          </p>
          <p>
            {minutes(r.duration)} de{" "}
            {m.sample ? minutes(m.sample.end - m.sample.start) : "—"} ·{" "}
            {r.percent?.toFixed(1).replace(".", ",")}% · Mínimo {m.minimum}%
          </p>
        </div>
      )}
      {q && (
        <div>
          <strong>
            {q.decision} · {stamp(q.at)}
          </strong>
          <p>{q.description}</p>
          <Docs files={q.files} />
          <p>{q.feedback}</p>
        </div>
      )}
      {!m.cancelled &&
        !admin &&
        (r.status === "Ausente" || q?.decision === "Complementar") && (
          <Form
            button="Enviar justificativa"
            submit={(f) =>
              run(
                {
                  action: "justify",
                  id: m.id,
                  description: f.get("description"),
                },
                f,
              )
            }
          >
            <Field
              name="description"
              label="Justificativa"
              type="area"
              value={q?.description}
              required
            />
            <Upload />
          </Form>
        )}
      {admin &&
        !m.cancelled &&
        person !== v.me.id &&
        q?.decision === "Enviada" && (
          <Form
            button="Registrar parecer"
            submit={(f) =>
              run({
                ...Object.fromEntries(f),
                action: "review",
                id: m.id,
                person,
              })
            }
          >
            <Pick
              name="decision"
              label="Parecer"
              options={["Complementar", "Aprovada", "Rejeitada"]}
              required
            />
            <Field
              name="feedback"
              type="area"
              label="Devolutiva ao integrante"
              required
            />
          </Form>
        )}
      {admin &&
        r.history?.map((h, i) => (
          <small key={i}>
            {when(Date.parse(h.at))} · {v.names[h.actor] || h.actor} ·{" "}
            {h.before} → {h.after} · {h.reason}
          </small>
        ))}
    </>
  );
}
export function Individual({ v, run }: Props) {
  const person = v.me.id,
    s = stats(v.meetings, person, v.countExcused);
  const list = v.meetings
    .filter((m) => m.records[person] && m.monitor !== false)
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div className="freq-page">
      <h1>Minha frequência</h1>
      <Overview
        countExcused={v.countExcused}
        rows={list
          .filter(
            (m) =>
              !m.optional &&
              !m.cancelled &&
              m.records[person].status !== "Não convocado",
          )
          .map((m) => m.records[person])}
      />
      <section className="box">
        <strong>
          {s.called} convocações · {s.partial} presenças parciais · {s.review}{" "}
          em análise
        </strong>
        <small>
          Presenças parciais e pendências não geram faltas. Vincule a conta
          usada no Meet em Meu perfil.
        </small>
      </section>
      {!list.length && <p>Sem convocações registradas.</p>}
      <details className="box">
        <summary>Evolução mensal</summary>
        {[...new Set(list.map((m) => m.date.slice(0, 7)))].map((month) => {
          const result = stats(
            list.filter((m) => m.date.startsWith(month)),
            person,
            v.countExcused,
          );
          return (
            <p key={month}>
              {month} · {result.rate} · {result.absent} injustificadas
              {result.present + result.absent > 0 && (
                <progress
                  aria-label={"Frequência em " + month}
                  className="block w-full accent-violet-400"
                  value={result.present}
                  max={
                    result.present +
                    result.absent +
                    (v.countExcused ? result.excused : 0)
                  }
                />
              )}
            </p>
          );
        })}
      </details>
      <Pages
        items={list}
        render={(m) => (
          <details key={m.id + m.records[person].at} className="box">
            <RecordTitle m={m} r={m.records[person]} />
            <p>
              {m.kind} {m.team} · {m.time} {m.optional ? "· Facultativa" : ""}
            </p>
            <Evidence {...{ v, run, person, m, r: m.records[person] }} />
          </details>
        )}
      />
    </div>
  );
}
// Sugestão para revisão humana. Nunca grava presença por semelhança.
function suggestMember(label: string, m: Meeting, people: Person[]) {
  const words = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(
        (w) =>
          w.length > 2 && !["das", "dos", "sem", "identificacao"].includes(w),
      );
  const key = words(label);
  if (key.length < 2) return "";
  const candidates = people.filter((p) => {
    const name = words(p.name);
    return (
      (m.records[p.id] || (m.googleEvent && p.status === "ACTIVE")) &&
      key[0] === name[0] &&
      key.every((w) => name.includes(w))
    );
  });
  return candidates.length === 1 ? candidates[0].id : "";
}
export function Controls({ v, run, range }: Base & { range: Meeting[] }) {
  const rules = v.rules ?? defaults;
  const [message, setMessage] = useState("");
  async function probe(f: FormData) {
    setMessage("Consultando…");
    try {
      const response = await fetch("/api/meet?check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...Object.fromEntries(f),
          link: String(f.get("link")).split("?")[0],
        }),
      });
      setMessage((await response.json()).message);
    } catch {
      setMessage(
        "Confira a sessão, o link e o horário de término. Use uma reunião encerrada nos últimos 30 dias.",
      );
    }
  }
  return (
    <>
      <section className="box">
        <GoogleResult />
        <h2>Google Meet · {v.meetConnected ? "Conectado" : "Desconectado"}</h2>
        <p>O LaIAMAP lê a agenda principal da LaIA a cada três minutos. Reuniões com Meet geram chamada e coleta de presença. Confira as contas sem vínculo em Reuniões e processamento.</p>
        <h3>Google Agenda e atas</h3>
        <p role="status">{v.googleAgenda?.error ||
          (v.googleAgenda?.last ? "Última leitura em " + when(v.googleAgenda.last) :
            v.googleAgenda ? "Primeira leitura pendente" : "Aguardando autorização da presidência")}</p>
        <small>Nas salas criadas na agenda da LaIA, o sistema solicita a transcrição automática do Meet. O organizador ou coorganizador precisa entrar pelo navegador com uma licença compatível. O Meet avisa os participantes. A minuta em PDF é enviada somente a laia@dcomp.ufs.br.</small>
        {v.googleAgenda?.error && v.me.role === "EXECUTIVE" && (
          <a className="btn" href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com?project=laiamap" target="_blank" rel="noopener noreferrer">Verificar Google Calendar API</a>
        )}
        {v.me.role === "EXECUTIVE" && v.meetConnected && !v.me.trial && (
          <div className="flex flex-wrap gap-2">
            <form method="post" action="/api/meet?institution">
              <button className="primary">{v.googleAgenda?.settings ? "Renovar permissões do Google" : "Autorizar Agenda e atas"}</button>
            </form>
            {v.googleAgenda && <form method="post" action="/api/meet?institution&agenda">
              <button className="btn">Atualizar agenda agora</button>
            </form>}
          </div>
        )}
        {v.me.role === "EXECUTIVE" && !v.me.trial && (
          <form
            method="post"
            action={
              "/api/meet?institution" + (v.meetConnected ? "&remove" : "")
            }
          >
            <button className="btn">
              {v.meetConnected ? "Desconectar" : "Autorizar Agenda e atas"}
            </button>
          </form>
        )}
        <h3>Planilha de auditoria</h3>
        <p>
          {v.sheetAccess
            ? v.sheetResult
              ? v.sheetResult.message + " · " + when(v.sheetResult.at)
              : "Sincronização pendente"
            : "Aguardando autorização da conta institucional"}
        </p>
        <small>
          A conexão institucional usa o Meet para ler sessões, o Drive para
          verificar permissões e o Sheets para atualizar apenas a planilha de
          assiduidade. Não exportamos anexos, justificativas ou notas.
        </small>
        {v.me.role === "EXECUTIVE" && !v.me.trial && v.meetConnected && (
          <form
            method="post"
            action={
              v.sheetAccess
                ? "/api/meet?institution&sync"
                : "/api/meet?institution"
            }
          >
            <button className="btn">
              {v.sheetAccess ? "Sincronizar agora" : "Autorizar planilha"}
            </button>
          </form>
        )}
        {v.me.role === "EXECUTIVE" && v.meetConnected && (
          <details>
            <summary>Verificar reunião encerrada</summary>
            <p>
              Consulta apenas os totais, sem registrar faltas ou enviar avisos.
            </p>
            <Form submit={probe} button="Consultar Meet">
              <Field name="link" type="url" label="Link do Meet" required />
              <Field name="date" type="date" label="Data" required />
              <Field name="time" type="time" label="Início" required />
              <Field
                name="end"
                type="datetime-local"
                label="Término"
                required
              />
            </Form>
            <p role="status">{message}</p>
          </details>
        )}
        <details>
          <summary>Critérios e alertas</summary>
          <Form
            submit={(f) => run({ action: "rules", ...Object.fromEntries(f) })}
          >
            <Field
              name="minimum"
              label="Presença mínima em novas reuniões (%)"
              type="number"
              value={String(rules.minimum)}
              required
            />
            <Field
              name="warning"
              label="Faltas para aviso"
              type="number"
              value={String(rules.warning)}
              required
            />
            <Field
              name="term"
              label="Faltas para revisão do termo"
              type="number"
              value={String(rules.term)}
              required
            />
            {reason}
          </Form>
        </details>
      </section>
      <details className="box">
        <summary>Reuniões e processamento · {range.length}</summary>
        <Pages
          items={range}
          render={(m) => {
            const submit =
              (action: string, extra: Record<string, unknown> = {}) =>
              (f: FormData) =>
                run({ action, id: m.id, ...Object.fromEntries(f), ...extra });
            return (
              <details key={m.id} className="box">
                <summary>
                  {day(m.date)} · {m.title} ·{" "}
                  {m.cancelled
                    ? "Cancelada"
                    : m.monitor === false
                      ? "Sem chamada"
                      : m.sync || "Manual"}
                </summary>
                <p>
                  {m.time} – {m.end?.replace("T", " ")} · {m.kind} {m.team}
                </p>
                {!m.cancelled && !m.minutesSent && !v.me.trial &&
                  (m.sample || (m.end && Date.parse(m.end + ":00-03:00") <= Date.now())) &&
                  <LocalMinutes key={m.id} id={m.id} viewer={v.me.id} />}
                {m.googleEvent && !m.cancelled && (
                  <section>
                    <strong>Google Agenda</strong>
                    {!!m.unmatched && <p>{m.unmatched} convite(s) sem vínculo único no cadastro.</p>}
                    <p>{m.minutesStatus || (m.transcription === "enabled" ? "Transcrição automática ativada" :
                      m.transcription === "unavailable" ? "Confira a licença e as permissões de transcrição no Meet" :
                      !m.link ? "Chamada manual · sem link do Meet" :
                      !m.nativeMeet || !v.googleAgenda?.settings ? "Ative a transcrição na sala do Meet" : "Aguardando configuração da sala")}</p>
                  </section>
                )}
                {m.link && (
                  <p>
                    Última consulta {when(m.checked)} · Mínimo {m.minimum}%
                  </p>
                )}
                {!m.cancelled && (
                  <>
                    {m.link && m.monitor && (
                      <Form button="Reprocessar" submit={submit("reprocess")}>
                        {reason}
                      </Form>
                    )}
                    {m.sample && (
                      <p>
                        {m.sample.participants.length} contas no Meet ·{" "}
                        {
                          m.sample.participants.filter(
                            (p) => !m.matches?.[p.key],
                          ).length
                        }{" "}
                        sem vínculo
                      </p>
                    )}
                    {m.sample?.participants.map((p) => (
                      <details key={p.key}>
                        <summary>
                          {p.label} · {p.intervals.length} sessões ·{" "}
                          {v.names[m.matches?.[p.key] || ""] ||
                            (m.matches?.[p.key] === "external"
                              ? "Externo"
                              : "Conferir vínculo")}
                        </summary>
                        {p.intervals.map(([a, b], i) => (
                          <p key={i}>
                            {when(a)} – {when(b)}
                          </p>
                        ))}
                        <Form
                          button="Confirmar vínculo"
                          submit={submit("match", { key: p.key })}
                        >
                          <Pick
                            name="person"
                            label="Identidade verificada"
                            value={
                              m.matches?.[p.key] ||
                              suggestMember(p.label, m, v.people)
                            }
                            empty="Selecione"
                            required
                            options={[
                              ...v.people.filter((p) => m.records[p.id] || (m.googleEvent && p.status === "ACTIVE")),
                              { id: "external", name: "Participante externo" },
                            ]}
                          />
                          {p.signedIn && (
                            <label>
                              <input type="checkbox" name="remember" />{" "}
                              Reconhecer esta conta nas próximas reuniões
                            </label>
                          )}
                          {reason}
                        </Form>
                      </details>
                    ))}
                    {!m.sample && !m.eventId && (
                      <details>
                        <summary>Reagendar ou ajustar convocação</summary>
                        <Form
                          submit={(f) =>
                            submit("reschedule", {
                              people: f.getAll("people"),
                            })(f)
                          }
                        >
                          <Field
                            name="link"
                            type="url"
                            label="Link do Google Meet"
                            value={m.link}
                          />
                          <Field
                            name="start"
                            label="Início"
                            type="datetime-local"
                            required
                            value={m.date + "T" + m.time}
                          />
                          <Field
                            name="end"
                            label="Término"
                            type="datetime-local"
                            required
                            value={m.end}
                          />
                          <Multi
                            name="people"
                            label="Convocados"
                            required
                            options={v.people.filter(
                              (p) => p.status === "ACTIVE",
                            )}
                            values={Object.keys(m.records)}
                          />
                          {reason}
                        </Form>
                      </details>
                    )}
                    <details>
                      <summary>Cancelar reunião</summary>
                      <Form
                        button="Confirmar cancelamento"
                        submit={submit("cancelMeeting")}
                      >
                        {reason}
                      </Form>
                    </details>
                  </>
                )}
                {m.changes?.map((h, i) => (
                  <small key={i}>
                    {stamp(h.at)} · {v.names[h.actor]} · {h.reason}
                  </small>
                ))}
              </details>
            );
          }}
        />
      </details>
    </>
  );
}
export function Reports({
  list,
  countExcused,
}: {
  list: Entry[];
  countExcused: boolean;
}) {
  const rows = list.filter(
    ({ m, r }) =>
      !m.cancelled &&
      !m.optional &&
      m.monitor !== false &&
      r.status !== "Não convocado",
  );
  function download(selection: Entry[]) {
    const cells = [
      [
        "Data",
        "Reunião",
        "Nome",
        "Diretoria",
        "Situação",
        "Entrada",
        "Saída",
        "Permanência",
        "Percentual",
      ],
      ...selection.map(({ p, m, r }) => [
        m.date,
        m.title,
        p.name,
        (r.teams ?? p.teams).join(", "),
        label(r),
        when(r.first),
        when(r.last),
        minutes(r.duration),
        r.percent?.toFixed(2) || "",
      ]),
    ];
    const csv = cells
      .map((row) =>
        row
          .map(
            (s) =>
              '"' +
              (/^[\s]*[=+@-]/.test(s) ? "'" : "") +
              s.replaceAll('"', '""') +
              '"',
          )
          .join(";"),
      )
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
    );
    a.download = "frequencia.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <AttendanceCharts
      rows={rows}
      countExcused={countExcused}
      download={download}
    />
  );
}
