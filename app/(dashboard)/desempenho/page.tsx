import { criteria } from "@/lib/portal/model";
import { requireUser } from "@/lib/auth/session";
import {
  eligiblePeople,
  evaluate,
  period,
  dateKey,
  minimum,
} from "@/lib/portal/performance";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AutoUpdate } from "./refresh";
import "@/components/portal/portal.css";
export const metadata = { title: "Nota Técnica | LaIAMAP" };
const day = (ms: number) => dateKey(ms).split("-").reverse().join("/");
const number = (n: number) => n.toFixed(1).replace(".", ",");
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ member?: string; end?: string; mode?: string }>;
}) {
  const { user, state } = await requireUser();
  const query = await searchParams;
  const people = eligiblePeople(state, user);
  const person = query.member
    ? people.find((p) => p.id === query.member)
    : (people.find((p) => p.id === user.id) ?? people[0]);
  if (query.member && !person) notFound();
  const now = new Date().getTime();
  if (
    query.end &&
    (!z.string().date().safeParse(query.end).success ||
      query.end > dateKey(now) ||
      query.end < "1900-01-01")
  )
    notFound();
  const all = query.mode === "all";
  const range = period(now, query.end, all);
  const result = person && evaluate(state, person.id, range);
  const history = person
    ? Array.from({ length: 4 }, (_, i) =>
        evaluate(
          state,
          person.id,
          period(now, dateKey(range.end - (3 - i) * 90 * 86400000)),
        ),
      )
    : [];
  return (
    <main className="portal dashboard-main" id="main-content">
      <AutoUpdate />
      <h1>Nota Técnica</h1>
      {!person || !result ? (
        <p>Nenhum integrante disponível.</p>
      ) : (
        <>
          <form className="filters" key={JSON.stringify(query)}>
            {user.role !== "MEMBER" && (
              <label>
                Integrante
                <select name="member" defaultValue={person.id}>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Período
              <select name="mode" defaultValue={all ? "all" : "90"}>
                <option value="90">90 dias</option>
                <option value="all">Acumulado</option>
              </select>
            </label>
            <label>
              Até (em branco, hoje)
              <input
                name="end"
                type="date"
                min="1900-01-01"
                max={dateKey(now)}
                defaultValue={query.end}
              />
            </label>
            <button className="primary">Consultar</button>
          </form>
          <section className="box bg-gradient-to-br from-violet-500/15 to-transparent">
            <h2>{person.name}</h2>
            <p>
              {all ? "Desde o início" : day(range.start)} até {day(range.end)} ·{" "}
              {result.records === 1 ? "1 registro" : result.records + " registros distintos"}
            </p>
            <div className="bar">
              <strong className="text-xl text-violet-200">
                {result.label}
              </strong>
              {result.score !== null && (
                <span>
                  <b className="text-4xl">{number(result.score)}</b> / 10
                </span>
              )}
            </div>
            {result.score !== null ? (
              <progress
                className="w-full accent-violet-500"
                aria-label="Nota Técnica"
                max={10}
                value={result.score}
              />
            ) : (
              <p>
                São necessários pelo menos {minimum} registros distintos para
                calcular a nota.
              </p>
            )}
            <small>
              Atualizado em{" "}
              {new Date(now).toLocaleString("pt-BR", {
                timeZone: "America/Maceio",
              })}{" "}
              · horário de Brasília
            </small>
          </section>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {result.dimensions.map((p) => (
              <section key={p.label} className="box">
                <div className="bar">
                  <h2>{p.label}</h2>
                  <strong>
                    {p.value === null ? "—" : number(p.value * 100) + "%"}
                  </strong>
                </div>
                {p.value !== null ? (
                  <>
                    <progress
                      aria-label={p.label}
                      className="w-full accent-violet-400"
                      value={p.value}
                      max={1}
                    />
                    <span>
                      {p.label === "Qualidade"
                        ? p.count + " avaliações"
                        : p.sum + " de " + p.count}{" "}
                      · peso efetivo {number(100 * p.share)}%
                    </span>
                  </>
                ) : (
                  <p>Sem registros elegíveis</p>
                )}
                <small>Peso base {p.weight}%</small>
              </section>
            ))}
          </div>
          <section className="box">
            <h2>Evolução em períodos de 90 dias</h2>
            {history.map((h) => (
              <div
                key={h.end}
                className="grid items-center gap-2 sm:grid-cols-2"
              >
                <span>
                  {day(h.start)} a {day(h.end)}
                </span>
                {h.score === null ? (
                  <small>Dados insuficientes</small>
                ) : (
                  <div className="flex gap-3 items-center">
                    <progress
                      aria-label={"Até " + day(h.end)}
                      className="min-w-0 flex-1 accent-violet-400"
                      value={h.score}
                      max={10}
                    />
                    <b>{number(h.score)}</b>
                  </div>
                )}
              </div>
            ))}
          </section>
          <details className="box">
            <summary>Como a nota é calculada?</summary>
            <div className="space-y-3 leading-relaxed">
              <p>
                Multiplicamos por 10 a média ponderada dos percentuais
                disponíveis. Na falta de dados, dividimos pelo total dos pesos
                disponíveis. Cada tarefa e reunião conta uma vez para a amostra
                mínima, mesmo quando participa de várias dimensões.
              </p>
              <p>
                <b>Prazos</b> · Entre as tarefas aprovadas no período com prazo,
                quantas foram entregues a tempo. Usamos o último envio aceito,
                ou a conclusão se o envio não foi registrado.
              </p>
              <p>
                <b>Conclusão</b> · Das tarefas com prazo vencido no período,
                quantas estavam concluídas na data de corte. Vale o prazo
                autorizado naquela data. Tarefas canceladas ficam fora.
              </p>
              <p>
                <b>Frequência</b> · Presenças divididas por presenças e faltas
                injustificadas desde o ingresso. Faltas justificadas e registros
                pendentes ficam fora. Sem data de ingresso confirmada, esta
                dimensão não recebe peso.
              </p>
              <p>
                <b>Qualidade</b> · Média da fração de quatro critérios atendidos
                por entrega concluída e avaliada formalmente por outro gestor.
                Sem avaliação, a entrega não entra nessa média. Cada critério
                vale 25%.
              </p>
              <ul className="list-disc pl-5">
                {criteria.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p>
                Os períodos anteriores usam as versões disponíveis até a data de
                corte. Alterações anteriores ao início do versionamento podem
                não ter registro completo.
              </p>
              <p>
                Excelente a partir de 9, muito bom a partir de 8, bom a partir
                de 7, regular a partir de 6. Abaixo de 6, necessita atenção.
                Indicador informativo, sem sanções automáticas.
              </p>
            </div>
          </details>
        </>
      )}
    </main>
  );
}
