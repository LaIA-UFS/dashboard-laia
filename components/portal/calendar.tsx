import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import {
  canRecordAttendance,
  today,
  type CalendarEvent as Entry,
} from "@/lib/portal/model";
import { manages } from "@/lib/portal/calendar";
import {
  Modal,
  Form,
  Pick,
  Field,
  Multi,
  Docs,
  Upload,
  day,
  rows,
  type Props,
} from "./common";
import { color } from "./colors";
const unique = (s: string[]) => [...new Set(s.filter(Boolean))];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const shift = (d: string, n: number) =>
  iso(new Date(Date.parse(d) + 86400000 * n));
const month = (d: string, n: number) =>
  iso(new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 + n, 1)));
const date = (s: string) => s.slice(0, 10);
const time = (s: string) => s.slice(11);
const when = (s: string) => day(date(s)) + " · " + time(s);
const icons: Record<string, string> = {
  Entrega: "◆",
  Evento: "●",
  Reunião: "◈",
  Atividade: "▲",
  Projeto: "■",
};
export function Calendar({ v, run, target }: Props) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick(n => n + 1), 60000);
    return () => clearInterval(timer);
  }, []);
  const now = today(),
    [mode, setMode] = useState("Mês"),
    [focus, go] = useState(now),
    [id, open] = useState(target),
    [editing, edit] = useState(false),
    [all, setAll] = useState(false),
    [expanded, expand] = useState(false),
    [filters, filter] = useState<Record<string, string>>({});
  const data = v.events || [],
    item = data.find((e) => e.id === id),
    admin = v.me.role === "EXECUTIVE",
    project = (key: string) => v.projects.find((p) => p.id === key)?.name;
  const list = data.filter(
    (e) =>
      (!filters.team || filters.team === (e.team || "Exec")) &&
      (!filters.project || filters.project === e.project) &&
      (!filters.kind || filters.kind === e.kind) &&
      (!filters.owner || [e.creator, ...e.people].includes(filters.owner)),
  );
  const first = mode === "Mês" ? month(focus, 0) : focus,
    start = shift(first, -new Date(first).getUTCDay());
  const dates = Array.from(
    {
      length:
        mode === "Mês"
          ? Math.ceil(
              (Date.parse(month(first, 1)) - Date.parse(start)) / 604800000,
            ) * 7
          : 7,
    },
    (_, i) => shift(start, i),
  );
  const on = (d: string) =>
    list.filter((e) => date(e.start) <= d && date(e.end) >= d);
  const move = (n: number) =>
    go(
      mode === "Mês"
        ? month(focus, n)
        : shift(
            focus,
            n * (mode === "Semana" ? 7 : mode === "Agenda" ? 30 : 1),
          ),
    );
  const close = () => {
    open("");
    edit(false);
  };
  const status = (e: Entry) => {
    if (e.source !== "meeting" || e.stage) return e.stage;
    if (clock < e.start) return "Agendada";
    return clock < e.end ? "No horário previsto" : "Horário encerrado";
  };
  const show = (e: Entry) => (
    <button
      type="button"
      key={e.id}
      className="agenda-row"
      style={{ borderLeftColor: color(e.team) }}
      onClick={() => open(e.id)}
    >
      <span style={{ color: color(e.team) }}>
        {icons[e.kind]} {e.kind} · {e.team || "Exec"}
      </span>
      <strong>{e.title}</strong>
      <small>
        {when(e.start)} {status(e) && " · " + status(e)}
      </small>
    </button>
  );
  const clock =
    now +
    "T" +
    new Date().toLocaleTimeString("pt-BR", {
      timeZone: "America/Maceio",
      hour: "2-digit",
      minute: "2-digit",
    });
  const upcoming = list.filter(
    (e) =>
      e.end >= clock && e.stage !== "Concluída" && e.stage !== "Finalizado",
  );
  const view =
    mode === "Dia"
      ? on(focus)
      : mode === "Semana"
        ? list.filter((e) => date(e.start) <= dates[6] && date(e.end) >= start)
        : list.filter(
            (e) => date(e.end) >= focus && date(e.start) < shift(focus, 30),
          );
  const title =
    mode === "Mês"
      ? new Date(first).toLocaleDateString("pt-BR", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        })
      : mode === "Semana"
        ? day(start) + " – " + day(dates[6])
        : mode === "Dia"
          ? day(focus)
          : day(focus) + " – " + day(shift(focus, 29));
  const count = Object.values(filters).filter(Boolean).length;
  const selected = mode === "Mês" ? on(focus) : view;
  const teams = unique([...v.teams, ...data.map((e) => e.team || "Exec")]);
  return (
    <div className="calendar-view grid min-w-0 gap-5">
      <div className="bar calendar-heading">
        <div>
          <h1>Calendário</h1>
          <small>
            <span className="hidden md:inline">Agenda da liga · </span>Horário
            de Maceió
          </small>
        </div>
        {v.me.role !== "MEMBER" && (
          <button
            className="primary"
            onClick={() => {
              open("");
              edit(true);
              setAll(false);
            }}
          >
            <Plus size={16} />
            Novo evento
          </button>
        )}
      </div>
      <section className="box calendar-controls">
        <div className="bar">
          <div className="calendar-modes flex flex-wrap gap-1">
            {["Mês", "Semana", "Dia", "Agenda"].map((m) => (
              <button
                key={m}
                aria-pressed={mode === m}
                className={mode === m ? "primary" : "btn"}
                onClick={() => setMode(m)}
              >
                {m}
              </button>
            ))}
          </div>
          <button
            className="btn md:hidden"
            aria-controls="calendar-filters"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            <SlidersHorizontal size={15} />
            Filtros {count > 0 && "(" + count + ")"}
          </button>
          <button className="btn" onClick={() => go(now)}>
            Hoje
          </button>
        </div>
        <div
          id="calendar-filters"
          className={expanded ? "grid gap-3" : "hidden gap-3 md:grid"}
        >
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {(
              [
                ["team", "Diretoria", teams],
                [
                  "project",
                  "Projeto",
                  v.projects.filter((p) =>
                    data.some((e) => e.project === p.id),
                  ),
                ],
                ["kind", "Tipo", Object.keys(icons)],
                [
                  "owner",
                  "Responsável",
                  unique(data.flatMap((e) => [e.creator, ...e.people])).map(
                    (id) => ({ id, name: v.names[id] }),
                  ),
                ],
              ] as [string, string, string[] | { id: string; name: string }[]][]
            ).map(([key, label, options]) => (
              <Pick
                key={key + ":" + (filters[key] || "")}
                value={filters[key]}
                name={key}
                label={label}
                empty="Todos"
                options={options}
                onChange={(value) => filter({ ...filters, [key]: value })}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {teams.map((t) => (
              <span key={t} style={{ color: color(t) }}>
                ● {t}
              </span>
            ))}
          </div>
          {count > 0 && (
            <button className="btn md:hidden" onClick={() => filter({})}>
              Limpar filtros
            </button>
          )}
        </div>
      </section>
      <div className="bar calendar-period">
        <button className="btn" aria-label="Anterior" onClick={() => move(-1)}>
          <ChevronLeft size={16} />
        </button>
        <h2 className="capitalize" aria-live="polite">
          {title}
        </h2>
        <button className="btn" aria-label="Próximo" onClick={() => move(1)}>
          <ChevronRight size={16} />
        </button>
      </div>
      {mode === "Mês" && (
        <div className="calendar-month grid grid-cols-7 gap-1">
          {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((d) => (
            <small key={d} className="text-center">
              {d}
            </small>
          ))}
          {dates.map((d) => {
            const events = on(d);
            return (
              <button
                key={d}
                aria-current={d === now ? "date" : undefined}
                aria-pressed={d === focus}
                aria-label={day(d) + ", " + events.length + " registros"}
                className={
                  "grid min-h-16 min-w-0 content-start rounded-lg border bg-card p-1 text-left text-xs md:min-h-24 md:p-2 " +
                  (d === now ? "border-violet-400 bg-violet-500/20 " : "") +
                  (focus === d ? "ring-1 ring-violet-300 " : "") +
                  (mode === "Mês" && d.slice(0, 7) !== focus.slice(0, 7)
                    ? "opacity-50"
                    : "")
                }
                onClick={() => {
                  go(d);
                  if (window.matchMedia("(min-width: 768px)").matches)
                    document.getElementById("day-events")?.scrollIntoView({
                      behavior: "smooth",
                      block: "nearest",
                    });
                }}
              >
                <strong>{+d.slice(-2)}</strong>
                <span
                  aria-hidden="true"
                  className="flex h-1.5 items-center justify-center gap-0.5 md:hidden"
                >
                  {events.slice(0, 3).map((e) => (
                    <i
                      key={e.id}
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: color(e.team) }}
                    />
                  ))}
                </span>
                <span className="hidden gap-1 md:grid">
                  {events.slice(0, 3).map((e) => (
                    <span
                      key={e.id}
                      className="min-w-0 truncate"
                      style={{ color: color(e.team) }}
                    >
                      {icons[e.kind]}
                      <span className="hidden md:inline"> {e.title}</span>
                    </span>
                  ))}
                  {events.length > 3 && <small>+{events.length - 3}</small>}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
        <section id="day-events" className="box">
          <h2 aria-live="polite">
            {mode === "Mês" || mode === "Dia" ? (
              <>
                <span className="capitalize md:hidden">
                  {new Date(focus).toLocaleDateString("pt-BR", {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    timeZone: "UTC",
                  })}
                </span>
                <span className="hidden md:inline">{day(focus)}</span>
              </>
            ) : mode === "Semana" ? (
              "Nesta semana"
            ) : (
              "Próximos 30 dias"
            )}
          </h2>
          {selected.map(show)}
          {!selected.length && <small>Nenhum compromisso neste período.</small>}
        </section>
        <aside className="box">
          <h2>A seguir</h2>
          {upcoming.slice(0, 5).map(show)}
          {!upcoming.length && <small>Sem próximas entregas ou eventos.</small>}
        </aside>
      </div>
      {item && !editing && (
        <Modal title={item.title} close={close}>
          <strong style={{ color: color(item.team) }}>
            {item.kind} · {item.team || "Executiva"}{" "}
            {status(item) && " · " + status(item)}
          </strong>
          <p>
            {when(item.start)}{" "}
            {item.end !== item.start && " até " + when(item.end)}
          </p>
          <p className="whitespace-pre-wrap">{item.description}</p>
          {item.project && <p>Projeto · {project(item.project)}</p>}
          {item.creator && <p>Criado por {v.names[item.creator]}</p>}
          <p>
            {item.all
              ? "Toda a liga"
              : [...item.groups, ...item.people.map((k) => v.names[k])].join(
                  ", ",
                )}
          </p>
          {item.place}
          <p>{item.notes}</p>
          {item.link && (
            <a
              className="underline"
              rel="noreferrer"
              target="_blank"
              href={item.link}
            >
              Acessar link
            </a>
          )}
          <Docs files={item.files} />
          {item.source === "task" && (
            <a className="primary" href={"/tarefas?id=" + item.id}>
              Abrir card
            </a>
          )}
          {item.source === "meeting" && canRecordAttendance(v.me) && (
            <a className="btn" href="/frequencia">
              Frequência
            </a>
          )}
          {manages(v.me, item) &&
            (admin ||
              item.people.every((id) =>
                v.people.find((p) => p.id === id)?.teams.includes(item.team),
              )) && (
              <div className="bar">
                {item.kind !== "Reunião" && !/^https?:\/\/meet\.google\.com\//i.test(item.link) && <button
                  className="primary"
                  onClick={() => {
                    edit(true);
                    setAll(item.all);
                  }}
                >
                  Editar
                </button>}
                <button
                  className="btn"
                  onClick={async () => {
                    if (
                      confirm("Excluir evento e cancelar os lembretes?") &&
                      (await run({ action: "deleteEvent", id }))
                    )
                      close();
                  }}
                >
                  Excluir
                </button>
              </div>
            )}
        </Modal>
      )}
      {editing && (
        <Modal
          title={item ? "Editar compromisso" : "Novo evento"}
          close={close}
        >
          <Form
            submit={async (f) => {
              if (
                await run(
                  {
                    ...Object.fromEntries(f),
                    id: item?.id,
                    action: "event",
                    all,
                    groups: f.getAll("groups"),
                    people: f.getAll("people"),
                    remove: f.getAll("remove"),
                  },
                  f,
                )
              )
                close();
            }}
          >
            <Field name="title" label="Título" required value={item?.title} />
            <div className={rows}>
              <Pick
                name="kind"
                label="Tipo"
                options={["Evento", "Atividade"]}
                value={item?.kind}
                required
              />
              <Pick
                name="team"
                label="Diretoria"
                options={v.teams}
                value={item?.team}
                required
              />
            </div>
            <Field
              name="description"
              type="area"
              label="Descrição"
              value={item?.description}
            />
            <Pick
              name="project"
              label="Projeto"
              options={v.projects.filter(
                (p) => p.active || p.id === item?.project,
              )}
              empty="Sem projeto"
              value={item?.project}
            />
            <div className={rows}>
              <Field
                name="start"
                type="datetime-local"
                label="Início"
                value={item?.start || focus + "T09:00"}
                required
              />
              <Field
                name="end"
                type="datetime-local"
                label="Término"
                value={item?.end || focus + "T10:00"}
                required
              />
              <Field name="place" label="Local" value={item?.place} />
              <Field
                name="link"
                type="url"
                label="Link de acesso"
                value={item?.link}
              />
            </div>
            <small>Agende reuniões na Agenda Google da LaIA.</small>
            {admin && (
              <label>
                <input
                  type="checkbox"
                  checked={all}
                  onChange={(e) => setAll(e.target.checked)}
                />{" "}
                Toda a liga
              </label>
            )}
            {!all && (
              <>
                <p>
                  Escolha diretorias ou integrantes{" "}
                  <span className="text-red-500">*</span>
                </p>
                <div className={rows}>
                  <Multi
                    name="groups"
                    label="Diretorias"
                    options={v.teams}
                    values={item?.groups}
                  />
                  <Multi
                    name="people"
                    label="Integrantes"
                    options={v.people.filter((p) => p.status === "ACTIVE")}
                    values={item?.people}
                  />
                </div>
              </>
            )}
            <Field
              name="advance"
              type="number"
              label="Lembrete extra em dias de antecedência (0 a 30)"
              value={String(item?.advance || 0)}
            />
            <small>Todos os participantes recebem um lembrete no dia.</small>
            <Field
              name="notes"
              type="area"
              label="Informações complementares"
              value={item?.notes}
            />
            {!!item?.files.length && (
              <Multi
                label="Remover arquivos"
                name="remove"
                options={item.files}
              />
            )}
            <Upload />
          </Form>
        </Modal>
      )}
    </div>
  );
}
