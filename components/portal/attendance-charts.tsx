import { participation } from "@/lib/portal/participation";
import { useState } from "react";
import { Download } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Meeting, Person, RecordRow } from "@/lib/portal/model";

type Entry = { m: Meeting; p: Person; r: RecordRow };
const legend = [
  ["Presente", "Presenças", "#57dfbb"],
  ["Ausente", "Injustificadas", "#ff758e"],
  ["Falta justificada", "Justificadas", "#8e9fff"],
  ["Pendente", "Pendentes", "#f5ba68"],
  ["Presença parcial", "Parciais", "#56c9fa"],
  ["Justificativa em análise", "Em análise", "#c595ff"],
];
function summary(items: Entry[], excused: boolean) {
  const counts = legend.map(
    ([key]) => items.filter((i) => i.r.status === key).length,
  );
  const base = counts[0] + counts[1] + (excused ? counts[2] : 0);
  return {
    counts,
    base,
    rate: base ? Math.round((100 * counts[0]) / base) : null,
  };
}
function Ring({ counts, size }: { counts: number[]; size: number }) {
  const total = counts.reduce((a, b) => a + b, 0);
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 100 100"
      style={{ transform: "rotate(-90deg)" }}
    >
      {counts.map((n, i) => {
        const part = (100 * n) / total;
        const start =
          (100 * counts.slice(0, i).reduce((a, b) => a + b, 0)) / total;
        const gap = n === total ? 0 : Math.min(0.65, part / 4);
        return n > 0 ? (
          <circle
            key={i}
            cx="50"
            cy="50"
            r="43"
            fill="none"
            stroke={legend[i][2]}
            strokeWidth="10"
            pathLength="100"
            strokeDasharray={String(part - gap) + " 100"}
            strokeDashoffset={-start}
          />
        ) : null;
      })}
    </svg>
  );
}
export function AttendanceCharts({
  rows,
  countExcused,
  download,
}: {
  rows: Entry[];
  countExcused: boolean;
  download: (rows: Entry[]) => void;
}) {
  const [chosen, choose] = useState("");
  const teams = new Map<string, Entry[]>();
  for (const item of rows)
    for (const team of new Set(item.r.teams ?? item.p.teams)) {
      if (!teams.has(team)) teams.set(team, []);
      teams.get(team)!.push(item);
    }
  const selected = teams.get(chosen) ?? rows;
  const { counts, rate, base } = summary(selected, countExcused);
  const months = new Map<string, Entry[]>();
  for (const item of selected) {
    const k = item.m.date.slice(0, 7);
    if (!months.has(k)) months.set(k, []);
    months.get(k)!.push(item);
  }
  const data = [...months.keys()].sort().map((key) => ({
    month: new Date(key + "-01T12:00Z")
      .toLocaleDateString("pt-BR", { month: "short", year: "2-digit" })
      .replace(" de ", "/")
      .replace(".", ""),
    ...summary(months.get(key)!, countExcused),
  }));
  const meeting = selected[0]?.m;
  const online =
    meeting && selected.every((item) => item.m.id === meeting.id)
      ? participation(meeting, new Set(selected.map((x) => x.p.id)))
      : [];
  const timeline = online.length > 0;
  const hour = (n: number) =>
    new Date(n).toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "America/Sao_Paulo",
    });
  const peak = Math.max(0, ...online.map((d) => d.online));
  if (!rows.length)
    return (
      <section className="box">
        Sem convocações obrigatórias para os filtros selecionados.
      </section>
    );
  return (
    <section className="report">
      <div className="bar">
        <h2>
          {teams.has(chosen) ? chosen : "Visão geral"} · {selected.length}{" "}
          convocações
        </h2>
        <button className="btn" onClick={() => download(selected)}>
          <Download size={15} /> Exportar CSV
        </button>
      </div>
      <div className="report-grid">
        <article className="box">
          <h2>Distribuição da frequência</h2>
          <div className="report-breakdown">
            <div className="report-ring">
              <Ring counts={counts} size={150} />
              <div>
                <strong>{rate === null ? "—" : rate + "%"}</strong>
                <small>Presença</small>
              </div>
            </div>
            <div>
              {legend.map(([, name, color], i) => (
                <div key={name} className="report-key">
                  <i style={{ background: color }} />
                  {name}
                  <b>{counts[i]}</b>
                </div>
              ))}
            </div>
          </div>
          <small>
            {counts[0]} presenças em {base} registros contabilizados. Faltas
            justificadas {countExcused ? "incluídas" : "excluídas"} no cálculo.
          </small>
        </article>
        <article className="box">
          <h2>{timeline ? "Participantes no Meet" : "Presença por mês"}</h2>
          <div
            style={{ height: 200, minWidth: 0 }}
            role="img"
            aria-label={
              timeline
                ? "Pico de " + peak + " integrantes conectados"
                : data
                    .map(
                      (d) =>
                        d.month +
                        " " +
                        (d.rate === null ? "sem taxa" : d.rate + "%"),
                    )
                    .join(", ")
            }
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={timeline ? online : data}
                margin={{ top: 14, right: 24, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="presenceFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#9484fa" stopOpacity={0.44} />
                    <stop offset="1" stopColor="#9484fa" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  vertical={false}
                  stroke="#ffffff18"
                  strokeDasharray="4 5"
                />
                <XAxis
                  dataKey={timeline ? "time" : "month"}
                  type={timeline ? "number" : "category"}
                  domain={timeline ? ["dataMin", "dataMax"] : undefined}
                  tickFormatter={timeline ? hour : undefined}
                  tickCount={5}
                  minTickGap={28}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#b7b5d2", fontSize: 12 }}
                  padding={{ left: 16, right: 16 }}
                />
                <YAxis
                  width={44}
                  domain={timeline ? [0, Math.max(peak, 1)] : [0, 100]}
                  allowDecimals={false}
                  ticks={timeline ? undefined : [0, 25, 50, 75, 100]}
                  unit={timeline ? "" : "%"}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "#b7b5d2", fontSize: 11 }}
                />
                <Tooltip
                  labelFormatter={timeline ? hour : undefined}
                  contentStyle={{
                    background: "#19172c",
                    border: "1px solid #514978",
                    borderRadius: 12,
                  }}
                  itemStyle={{ color: "white" }}
                />
                <Area
                  name={timeline ? "Conectados" : "Presença"}
                  unit={timeline ? "" : "%"}
                  type={timeline ? "stepAfter" : "linear"}
                  dataKey={timeline ? "online" : "rate"}
                  stroke="#ab9aff"
                  strokeWidth={3}
                  fill="url(#presenceFill)"
                  dot={
                    timeline
                      ? false
                      : { r: 5, fill: "#b7a6ff", stroke: "#302360" }
                  }
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <small>
            {timeline
              ? "Pico de " +
                peak +
                " pessoas conectadas ao mesmo tempo · horário de Brasília"
              : data.length === 1
                ? "Há apenas um mês no período selecionado."
                : "Toque em um ponto para consultar a taxa do mês."}
          </small>
        </article>
      </div>
      {teams.size > 0 && (
        <>
          <div className="bar">
            <h2>Por diretoria</h2>
            <button
              className="btn"
              aria-pressed={!teams.has(chosen)}
              onClick={() => choose("")}
            >
              Visão geral
            </button>
          </div>
          <div className="report-teams">
            {[...teams].map(([name, items]) => {
              const group = summary(items, countExcused);
              return (
                <button
                  className="box"
                  key={name}
                  aria-pressed={chosen === name}
                  onClick={() => choose(chosen === name ? "" : name)}
                >
                  <Ring counts={group.counts} size={54} />
                  <span>
                    <strong>{name}</strong>
                    <small className="block">
                      {group.counts[0]} presenças · {items.length} convocações
                    </small>
                  </span>
                  <b>{group.rate === null ? "—" : group.rate + "%"}</b>
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
