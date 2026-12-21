import { useDeferredValue, useRef, useMemo, useState, useEffect } from "react";
import { CalendarDays, Paperclip, Plus, Trash2 } from "lucide-react";
import {
  criteria,
  canManage,
  canDeleteTask,
  priorities,
  stages,
  overdue,
  type Task,
} from "@/lib/portal/model";
import {
  Required,
  type Props,
  Modal,
  Field,
  Form,
  Pick,
  Multi,
  Upload,
  Docs,
  Empty,
  rows,
  day,
  stamp,
} from "./common";

export function Tasks({ v, run, target }: Props) {
  const [open, select] = useState(target),
    [edit, editing] = useState(false);
  const [filters, set] = useState<Record<string, string>>({});
  const filter = useDeferredValue(filters);
  const tools = useRef<HTMLFormElement>(null);
  const [expanded, toggle] = useState(false);
  const [clock, tick] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => tick(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);
  const status = (t: Task) => (t.cancelled ? "Cancelada" : t.stage);
  const groups = [...stages, "Cancelada"];
  const activeFilters = Object.entries(filters).filter(
    ([k, v]) => k !== "q" && v,
  ).length;
  const projects = useMemo(
    () => new Map(v.projects.map((p) => [p.id, p.name])),
    [v.projects],
  );
  const [team, choose] = useState("");
  const [projectId, pickProject] = useState("");
  const roster = v.projects.find((p) => p.id === projectId)?.participants ?? [];
  const assignees = v.people.filter(
    (p) =>
      p.status === "ACTIVE" &&
      (projectId
        ? roster.includes(p.id) &&
          (v.me.role === "EXECUTIVE" || p.teams.includes(team))
        : !team || p.teams.includes(team)),
  );
  const task = v.tasks.find((t) => t.id === open);
  const member = v.me.role === "MEMBER";
  const close = () => {
    select("");
    editing(false);
  };
  const start = (t?: Task) => {
    select(t?.id || "");
    pickProject(t?.project || "");
    choose(t?.team ?? (v.me.role === "DIRECTOR" ? v.me.teams[0] : ""));
    editing(true);
  };
  const names = (t: Task) => t.people.map((k) => v.names[k]).join(", ");
  const project = (t: Task) => projects.get(t.project) || "Geral";
  const late = (t: Task) => overdue(t, clock);
  const list = v.tasks.filter(
    (t) =>
      (!filter.q || t.title.toLowerCase().includes(filter.q.toLowerCase())) &&
      (!filter.team || t.team === filter.team) &&
      (!filter.project || (t.project || "none") === filter.project) &&
      (!filter.person || t.people.includes(filter.person)) &&
      (!filter.priority || t.priority === filter.priority) &&
      (!filter.stage || status(t) === filter.stage) &&
      (!filter.due || t.due === filter.due) &&
      (!filter.late || late(t)),
  );
  const owners = Array.from(
    new Set(
      v.tasks
        .filter(
          (t) => !filters.project || (t.project || "none") === filters.project,
        )
        .flatMap((t) => t.people),
    ),
  ).map((id) => ({ id, name: v.names[id] }));
  return (
    <>
      <div className="bar">
        <h1>{member ? "Minhas Tarefas" : "Tarefas"}</h1>
        {!member && (
          <button className="primary" onClick={() => start()}>
            <Plus size={16} />
            Nova tarefa
          </button>
        )}
      </div>
      <form
        className="task-tools"
        ref={tools}
        onSubmit={(e) => {
          e.preventDefault();
          toggle(false);
          (document.activeElement as HTMLElement)?.blur();
        }}
        onChange={(e) => {
          if (e.target.getAttribute("name") === "project") {
            const person = e.currentTarget.querySelector<HTMLSelectElement>(
              "select[name=person]",
            );
            if (person) person.value = "";
          }
          set(
            Object.fromEntries(new FormData(e.currentTarget)) as Record<
              string,
              string
            >,
          );
        }}
        onReset={() => set({})}
      >
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Buscar por título" name="q" type="search" />
          </div>
          <button
            type="button"
            className="btn md:hidden!"
            aria-controls="task-options"
            aria-expanded={expanded}
            onClick={() => toggle(!expanded)}
          >
            Filtros{activeFilters ? " · " + activeFilters : ""}
          </button>
        </div>
        <div
          id="task-options"
          className={"filters " + (!expanded ? "task-collapsed" : "")}
        >
          <Pick
            name="project"
            label="Projeto"
            empty="Todos"
            options={[{ id: "none", name: "Geral" }, ...v.projects]}
          />
          <Pick name="team" label="Diretoria" empty="Todas" options={v.teams} />
          <Pick
            name="person"
            label="Responsável"
            empty="Todos"
            options={owners}
          />
          <Pick
            name="priority"
            label="Prioridade"
            empty="Todas"
            options={[...priorities]}
          />
          <Pick name="stage" label="Status" empty="Todos" options={groups} />
          <Field name="due" label="Prazo" type="date" />
          <div className="bar">
            <label>
              <input type="checkbox" name="late" /> Atrasadas
            </label>
            <button className="btn" type="reset">
              Limpar
            </button>
          </div>
          <button className="primary md:hidden!">Ver resultados</button>
        </div>
      </form>
      <div className="task-quick grid grid-cols-2 gap-2 md:hidden">
        {["Todas", "Atrasadas", ...groups].map((key) => {
          const late = key === "Atrasadas",
            stage = late || key === "Todas" ? "" : key;
          const selected =
            (filters.stage || "") === stage && !!filters.late === late;
          if (key === "Cancelada" && !v.tasks.some((t) => t.cancelled))
            return null;
          return (
            <button
              key={key}
              className="btn"
              aria-pressed={selected}
              onClick={() => {
                const form = tools.current!;
                form.querySelector<HTMLSelectElement>(
                  "select[name=stage]",
                )!.value = stage;
                form.querySelector<HTMLInputElement>(
                  "input[name=late]",
                )!.checked = late;
                set({ ...filters, stage, late: late ? "on" : "" });
              }}
            >
              {key}
              <span className="text-xs opacity-80">
                {
                  v.tasks.filter((t) =>
                    late ? overdue(t, clock) : !stage || stage === status(t),
                  ).length
                }
              </span>
            </button>
          );
        })}
      </div>
      <div className="bar md:hidden">
        <span role="status">
          {list.length} {list.length === 1 ? "tarefa" : "tarefas"}
        </span>
        {(activeFilters > 0 || filters.q) && (
          <button
            className="text-violet-200 min-h-11"
            onClick={() => tools.current?.reset()}
          >
            Limpar filtros
          </button>
        )}
      </div>
      {!list.length && <Empty>Nenhuma tarefa encontrada</Empty>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {groups.map((stage, i) => {
          const tasks = list
            .filter((t) => status(t) === stage)
            .sort((a, b) => Number(late(b)) - Number(late(a)));
          if (!tasks.length && (i === 4 || !list.length)) return null;
          return (
            <section
              key={stage}
              className={
                "space-y-3 md:rounded-xl md:border md:border-border/60 md:bg-secondary/25 md:p-3 " +
                (!tasks.length ? "hidden md:block" : "")
              }
            >
              <div className="bar">
                <h2 className="flex items-center gap-2">
                  <span
                    className={
                      "size-2 rounded-full " +
                      [
                        "bg-slate-400",
                        "bg-blue-400",
                        "bg-violet-400",
                        "bg-emerald-400",
                        "bg-zinc-500",
                      ][i]
                    }
                  />
                  {stage}
                </h2>
                <span className="tag">{tasks.length}</span>
              </div>
              {!tasks.length && <Empty>Nenhuma tarefa</Empty>}
              {tasks.map((t) => (
                <button
                  key={t.id}
                  onClick={() => select(t.id)}
                  className={"box task-card w-full " + (late(t) ? "late" : "")}
                >
                  <div className="bar">
                    <small>
                      {project(t)} · {t.team || "Executiva"}
                    </small>
                    <span
                      className={
                        "tag " +
                        [
                          "text-slate-300",
                          "text-blue-300",
                          "text-amber-300",
                          "text-rose-300",
                        ][priorities.indexOf(t.priority)]
                      }
                    >
                      {t.priority}
                    </span>
                  </div>
                  <strong>{t.title}</strong>
                  <span className="line-clamp-2 text-sm text-muted-foreground">
                    {t.description}
                  </span>
                  <span className="text-xs text-violet-200">{names(t)}</span>
                  <div className="bar border-t pt-2 text-xs">
                    <span
                      className={
                        late(t) ? "text-rose-300" : "text-muted-foreground"
                      }
                    >
                      <CalendarDays className="mr-1 inline" size={13} />
                      {day(t.due)} {t.time} {late(t) && "· Atrasada"}
                    </span>
                    {!!t.files.length && (
                      <span>
                        <Paperclip className="inline" size={13} />{" "}
                        {t.files.length}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </section>
          );
        })}
      </div>
      {edit && (
        <Modal title={task ? "Editar tarefa" : "Nova tarefa"} close={close}>
          <Form
            submit={async (f) => {
              if (
                await run(
                  {
                    ...Object.fromEntries(f),
                    files: undefined,
                    action: "task",
                    id: task?.id,
                    people: f.getAll("people"),
                    links: String(f.get("links")).split(/\s+/).filter(Boolean),
                  },
                  f,
                )
              )
                close();
            }}
          >
            <Field name="title" label="Título" value={task?.title} required />
            <Field
              name="description"
              label="Descrição"
              value={task?.description}
              type="area"
              required
            />
            <div className={rows}>
              <Pick
                label="Diretoria"
                required={v.me.role === "DIRECTOR"}
                name="team"
                options={v.teams}
                empty={
                  v.me.role === "EXECUTIVE" ? "Executiva · geral" : undefined
                }
                value={team}
                onChange={choose}
              />
              <Pick
                label="Projeto"
                name="project"
                options={v.projects.filter(
                  (p) => p.active || p.id === task?.project,
                )}
                empty="Tarefa geral"
                value={projectId}
                onChange={pickProject}
              />
            </div>
            <Multi
              required
              label="Responsáveis"
              name="people"
              key={team + "/" + projectId}
              options={assignees}
              selectAll={!!projectId}
              values={task?.project === projectId ? task.people : []}
            />
            <div className={rows}>
              <Pick
                required
                name="priority"
                label="Prioridade"
                options={[...priorities]}
                value={task?.priority || "Média"}
              />
              <Field type="date" label="Prazo" name="due" value={task?.due} />
              <Field
                type="number"
                label="Lembrete extra em dias antes do prazo (0 a 30)"
                name="advance"
                value={String(task?.advance || 0)}
              />
              <Field
                type="time"
                label="Horário de entrega (Brasília)"
                name="time"
                value={task?.time}
              />
            </div>
            <Field
              label="Links · um por linha"
              name="links"
              type="area"
              value={task?.links.join("\n")}
            />
            <Upload />
          </Form>
        </Modal>
      )}
      {!edit && task && (
        <Modal title={task.title} close={close}>
          <div className="bar">
            <span>
              {status(task)} · {task.priority}
            </span>
            {canDeleteTask(v.me, task) && (
              <button
                type="button"
                className="btn text-red-300!"
                onClick={async () => {
                  if (
                    confirm(
                      "Excluir “" +
                        task.title +
                        "” para todos os responsáveis? A tarefa sairá do quadro e do calendário. O histórico de entregas concluídas será preservado.",
                    ) &&
                    (await run({ action: "deleteTask", id: task.id }))
                  )
                    close();
                }}
              >
                <Trash2 size={16} />
                Excluir tarefa
              </button>
            )}
            {!task.cancelled && canManage(v.me, task) && (
              <button className="btn" onClick={() => start(task)}>
                Editar
              </button>
            )}
          </div>
          <p>
            {project(task)} · {task.team || "Executiva"} · {day(task.due)}{" "}
            {task.time}
          </p>
          <p className="whitespace-pre-wrap">{task.description}</p>
          <p>Responsáveis · {names(task)}</p>
          <small>
            Por {v.names[task.creator]} em {stamp(task.created)}{" "}
            {task.finished && " · Conclusão em " + stamp(task.finished)}
          </small>
          {task.links.map((url, i) => (
            <a href={url} target="_blank" rel="noopener noreferrer" key={i}>
              {url}
            </a>
          ))}
          <Docs files={task.files} />
          {!task.cancelled &&
            canManage(v.me, task) &&
            !task.people.includes(v.me.id) && (
              <>
                {task.finished && !task.evaluated && (
                  <details>
                    <summary>Avaliar qualidade da entrega</summary>
                    <form
                      className="grid gap-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const data = new FormData(e.currentTarget);
                        if (
                          confirm(
                            "Confirmar a avaliação definitiva desta entrega?",
                          )
                        )
                          void run({
                            action: "quality",
                            id: task.id,
                            checks: criteria.map(
                              (_, i) => data.get(String(i)) === "sim",
                            ),
                          });
                      }}
                    >
                      <small>
                        Avalie apenas quando os quatro critérios puderem ser
                        verificados. Cada sim vale 25%.
                      </small>
                      {criteria.map((label, i) => (
                        <label key={label}>
                          {label}
                          <Required />
                          <select required name={String(i)} defaultValue="">
                            <option value="">Selecione</option>
                            <option value="sim">Sim</option>
                            <option value="nao">Não</option>
                          </select>
                        </label>
                      ))}
                      <button className="primary">Registrar avaliação</button>
                    </form>
                  </details>
                )}
                <details key={task.finished || "cancel"}>
                  <summary>
                    {task.finished ? "Reabrir tarefa" : "Cancelar tarefa"}
                  </summary>
                  <form
                    className="grid gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (confirm("Confirmar alteração da tarefa?"))
                        void run({
                          action: "advance",
                          id: task.id,
                          op: task.finished ? "reopen" : "cancel",
                          note: new FormData(e.currentTarget).get("reason"),
                        });
                    }}
                  >
                    <Field required label="Motivo" name="reason" />
                    <button className="btn">
                      {task.finished
                        ? "Confirmar reabertura"
                        : "Confirmar cancelamento"}
                    </button>
                  </form>
                </details>
              </>
            )}
          {!task.cancelled && task.stage !== "Concluída" && (
            <form
              className="grid gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const op = (
                  (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement
                )?.value;
                if (!op) return;
                if (
                  op === "approve" &&
                  !confirm("Aprovar a entrega e concluir a tarefa?")
                )
                  return;
                if (
                  await run({
                    action: "advance",
                    id: task.id,
                    op,
                    note: new FormData(form).get("note"),
                  })
                )
                  form.reset();
              }}
            >
              <Field
                name="note"
                label={
                  <>
                    Andamento, entrega ou orientação
                    <Required />{" "}
                    <small>
                      (obrigatório ao registrar atualização ou devolver)
                    </small>
                  </>
                }
                type="area"
              />
              <div className="flex flex-wrap gap-2">
                <button value="note" className="btn">
                  Registrar atualização
                </button>
                {task.stage === "A fazer" && (
                  <button value="start" className="primary">
                    Iniciar tarefa
                  </button>
                )}
                {task.stage === "Em andamento" && (
                  <button value="review" className="primary">
                    Enviar para revisão
                  </button>
                )}
                {task.stage === "Em revisão" && canManage(v.me, task) && (
                  <>
                    <button value="return" className="btn">
                      Devolver
                    </button>
                    <button value="approve" className="primary">
                      Aprovar e concluir
                    </button>
                  </>
                )}
              </div>
            </form>
          )}
          {task.finished && !task.cancelled && canManage(v.me, task) && (
            <div className="grid gap-2">
              {task.people.map((person) => (
                <button
                  key={person}
                  className="btn"
                  onClick={async () => {
                    if (
                      confirm(
                        "Excluir esta tarefa da lista de " +
                          v.names[person] +
                          "? O histórico e a nota serão preservados.",
                      ) &&
                      (await run({
                        action: "removeCompleted",
                        id: task.id,
                        person,
                      }))
                    )
                      close();
                  }}
                >
                  Remover da lista de {v.names[person]}
                </button>
              ))}
            </div>
          )}
          <h2>Histórico</h2>
          {task.history.map((h, i) => (
            <div key={i} className="border-t pt-2">
              <small>
                {v.names[h.actor]} · {stamp(h.at)}
              </small>
              <p className="whitespace-pre-wrap">{h.text}</p>
            </div>
          ))}
        </Modal>
      )}
    </>
  );
}
