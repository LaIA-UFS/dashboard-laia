import { useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  Search,
  UserRoundMinus,
} from "lucide-react";
import type { Meeting, RecordRow } from "@/lib/portal/model";
import { Form, Field, Modal, day, type Props } from "./common";
import "./frequency.css";
export const norm = (x: string) =>
  x
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
export function Overview({
  rows,
  countExcused,
}: {
  rows: RecordRow[];
  countExcused: boolean;
}) {
  const count = (status: string) =>
    rows.filter((r) => r.status === status).length;
  const n = count("Presente"),
    a = count("Ausente"),
    j = count("Falta justificada"),
    total = n + a + (countExcused ? j : 0);
  const pct = total ? Math.round((100 * n) / total) : 0;
  return (
    <section className="freq-overview" aria-label="Resumo de frequência">
      <div className="freq-rate">
        <div
          className="freq-dial"
          style={{
            background: "conic-gradient(#69e2bd " + pct + "%,#ffffff18 0)",
          }}
        >
          <b>{total ? pct + "%" : "—"}</b>
        </div>
        <div>
          <h2>Taxa de presença</h2>
          <small>
            {total
              ? n + " de " + total + " registros contabilizados"
              : "Sem registros consolidados"}
          </small>
        </div>
      </div>
      {count("Presença parcial") > 0 && (
        <small>
          {count("Presença parcial")} com presença parcial · abaixo do mínimo de
          participação
        </small>
      )}
      <div className="freq-numbers">
        {[
          [n, "Presenças"],
          [a, "Injustificadas"],
          [j, "Justificadas"],
          [count("Pendente") + count("Justificativa em análise"), "Pendentes"],
        ].map(([num, title]) => (
          <div key={title}>
            <b>{num}</b>
            <span>{title}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
export function RecordTitle({
  m,
  r,
  name,
}: {
  m: Meeting;
  r: RecordRow;
  name?: string;
}) {
  const status = m.cancelled
    ? "Cancelada"
    : m.monitor === false
      ? "Sem controle"
      : r.status;
  return (
    <summary className="freq-title">
      <strong>{name || m.title}</strong>
      <ChevronDown size={16} />
      <small>
        {name && m.title + " · "}
        {day(m.date)} · {m.time}
      </small>
      <span data-status={status}>
        {status === "Ausente" ? "Falta injustificada" : status}
      </span>
    </summary>
  );
}
export function Absence({
  v,
  run,
  close,
  create,
}: Pick<Props, "v" | "run"> & { close: () => void; create: () => void }) {
  const [time] = useState(() => Date.now());
  const meetings = v.meetings
    .filter(
      (m) =>
        !m.optional &&
        !m.cancelled &&
        m.monitor !== false &&
        Date.parse((m.end || m.date + "T" + m.time) + ":00-03:00") <= time,
    )
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  const [id, select] = useState(""),
    [query, search] = useState(""),
    [person, choose] = useState("");
  const m = meetings.find((x) => x.id === id);
  const people = v.people
    .filter(
      (p) =>
        m &&
        p.id !== v.me.id &&
        p.status === "ACTIVE" &&
        m.records[p.id]?.status === "Pendente",
    )
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const picked = people.find((p) => p.id === person);
  return (
    <Modal title="Registrar falta" close={close}>
      <div className="freq-quick">
        {!meetings.length ? (
          <p>
            Não há reuniões obrigatórias encerradas com chamada disponível. Se a
            reunião foi pelo Meet, confira o processamento.
          </p>
        ) : (
          <>
            <label>
              Reunião encerrada
              <select
                value={id}
                onChange={(e) => {
                  select(e.target.value);
                  choose("");
                  search("");
                }}
              >
                <option value="">Escolha a reunião</option>
                {meetings.map((m) => (
                  <option key={m.id} value={m.id}>
                    {day(m.date)} · {m.title} · {m.time}
                  </option>
                ))}
              </select>
            </label>
            {m && (
              <>
                <small>
                  Apenas convocações pendentes. Para corrigir um registro, abra
                  o histórico.
                </small>
                {!people.length ? (
                  <p>Nenhuma chamada pendente nesta reunião.</p>
                ) : (
                  <>
                    <label>
                      Integrante
                      <input
                        type="search"
                        placeholder="Buscar por nome"
                        value={query}
                        onChange={(e) => {
                          search(e.target.value);
                          choose("");
                        }}
                      />
                    </label>
                    <div className="freq-choices">
                      {people
                        .filter((p) => norm(p.name).includes(norm(query)))
                        .map((p) => (
                          <button
                            key={p.id}
                            aria-pressed={person === p.id}
                            onClick={() => choose(p.id)}
                          >
                            {p.name}
                            <small>{p.teams.join(" · ")}</small>
                          </button>
                        ))}
                      {!people.some((p) =>
                        norm(p.name).includes(norm(query)),
                      ) && <small>Nenhum convocado encontrado.</small>}
                    </div>
                    {picked && (
                      <Form
                        key={picked.id}
                        button="Confirmar falta injustificada"
                        submit={async (f) => {
                          if (
                            await run({
                              action: "attendance",
                              id: m.id,
                              person: picked.id,
                              status: "Ausente",
                              notes: m.records[picked.id].notes,
                              reason: f.get("reason"),
                            })
                          )
                            close();
                        }}
                      >
                        <strong>
                          {picked.name} · {m.title}
                        </strong>
                        <Field
                          name="reason"
                          label="Motivo do registro"
                          required
                          value="Ausência verificada na chamada"
                        />
                        <small>
                          O integrante será avisado e poderá enviar uma
                          justificativa.
                        </small>
                      </Form>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
        <button
          className="btn"
          onClick={() => {
            close();
            create();
          }}
        >
          <CalendarDays size={16} />
          Cadastrar reunião
        </button>
      </div>
    </Modal>
  );
}
export function SearchBar({
  value,
  change,
}: {
  value: string;
  change: (s: string) => void;
}) {
  return (
    <div className="freq-find">
      <Search size={17} />
      <input
        type="search"
        aria-label="Buscar integrante ou reunião"
        placeholder="Buscar integrante ou reunião"
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </div>
  );
}
export function AddAbsence({ open }: { open: () => void }) {
  return (
    <button className="primary" onClick={open}>
      <UserRoundMinus size={16} />
      Registrar falta
    </button>
  );
}
