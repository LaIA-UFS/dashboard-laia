import { useState } from "react";
import { CalendarDays, Paperclip, Plus } from "lucide-react";
import {
  canManage,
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
  const [filter, set] = useState<Record<string, string>>({});
  const [team, choose] = useState("");
  const task = v.tasks.find((t) => t.id === open);
  const member = v.me.role === "MEMBER";
  const close = () => {
    select("");
    editing(false);
  };
  const start = (t?: Task) => {
    select(t?.id || "");
    choose(t?.team ?? (v.me.role === "DIRECTOR" ? v.me.teams[0] : ""));
    editing(true);
  };
  const names = (t: Task) => t.people.map((k) => v.names[k]).join(", ");
  const project = (t: Task) =>
    v.projects.find((p) => p.id === t.project)?.name || "Geral";
  const late = (t: Task) => overdue(t);
  const list = v.tasks.filter(
    (t) =>
      (!filter.q || t.title.toLowerCase().includes(filter.q.toLowerCase())) &&
      (!filter.team || t.team === filter.team) &&
      (!filter.project || (t.project || "none") === filter.project) &&
      (!filter.person || t.people.includes(filter.person)) &&
      (!filter.priority || t.priority === filter.priority) &&
      (!filter.stage || t.stage === filter.stage) &&
      (!filter.due || t.due === filter.due) &&
      (!filter.late || late(t)),
  );
  const owners = Array.from(new Set(v.tasks.flatMap((t) => t.people))).map(
    (id) => ({ id, name: v.names[id] }),
  );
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
        <Field label="Buscar por título" name="q" type="search" />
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
        <Pick name="stage" label="Status" empty="Todos" options={[...stages]} />
        <Field name="due" label="Prazo" type="date" />
        <div className="bar">
          <label>
            <input type="checkbox" name="late" /> Atrasadas
          </label>
          <button className="btn" type="reset">
            Limpar
          </button>
        </div>
      </form>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stages.map((stage, i) => {
          const tasks = list.filter((t) => t.stage === stage);
          return (
            <section
              key={stage}
              className="space-y-3 rounded-xl border border-border/60 bg-secondary/25 p-3"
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
                  className="box w-full"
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
                value={task?.project}
              />
            </div>
            <Multi
              required
              label="Responsáveis"
              name="people"
              options={v.people.filter(
                (p) =>
                  p.status === "ACTIVE" &&
                  (!team ||
                    p.teams.includes(team) ||
                    task?.people.includes(p.id)),
              )}
              values={task?.people}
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
              {task.stage} · {task.priority}
            </span>
            {canManage(v.me, task) && (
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
          {task.stage !== "Concluída" && (
            <form
              className="grid gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const op = (
                  (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement
                ).value;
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
