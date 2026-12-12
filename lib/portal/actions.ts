import { randomUUID } from "node:crypto";
import { z } from "zod";
import { PDFDocument } from "pdf-lib";
import {
  audit,
  check,
  current,
  issue,
  Problem,
  reveal,
  revoke,
} from "./accounts.ts";
import { transact } from "./store.ts";
import { notify, visible } from "./access.ts";
import {
  attendance,
  priorities,
  canManage,
  type User,
  type State,
  type Task,
  type Attachment,
} from "./model.ts";

const id = z.string().regex(/^(?:root|[a-f0-9-]{32,36})$/);
const ids = z
  .array(id)
  .max(500)
  .transform((v) => [...new Set(v)]);
const text = z.string().trim().max(5000);
const title = z.string().trim().min(1).max(160);
const team = z.string().trim().max(64);
const teams = z
  .array(team.min(1))
  .max(50)
  .transform((v) => [...new Set(v)]);
const date = z.string().date();
const person = z.object({
  role: z.enum(["EXECUTIVE", "DIRECTOR", "MEMBER"]),
  teams,
  position: title,
  duty: text,
  since: z.string().max(20),
});
const schema = z.discriminatedUnion("action", [
  person.extend({ action: z.literal("create"), name: title }),
  person.extend({ action: z.literal("profile"), id }),
  z.object({
    action: z.literal("account"),
    id,
    op: z.enum(["reset", "reveal", "revoke", "ACTIVE", "SUSPENDED", "BANNED"]),
    reason: text,
  }),
  z.object({ action: z.literal("team"), name: team.min(1), previous: team }),
  z.object({
    action: z.literal("task"),
    id: id.optional(),
    title,
    description: text.min(1),
    team,
    people: ids,
    project: z.union([id, z.literal("")]),
    priority: z.enum(priorities),
    due: z.union([date, z.literal("")]),
    links: z
      .array(
        z
          .string()
          .url()
          .max(1024)
          .regex(/^https?:\/\//i),
      )
      .max(12),
  }),
  z.object({
    action: z.literal("advance"),
    id,
    op: z.enum(["start", "review", "return", "approve", "note"]),
    note: text,
  }),
  z.object({
    action: z.literal("send"),
    subject: title,
    body: text.min(1),
    all: z.boolean(),
    people: ids,
    teams,
  }),
  z.object({ action: z.literal("read"), id }),
  z.object({ action: z.literal("seen"), id: id.optional() }),
  z.object({
    action: z.literal("meeting"),
    title,
    description: text,
    date,
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    kind: z.enum(["Geral", "Diretoria", "Seleção"]),
    team,
    people: ids,
    notes: text,
  }),
  z.object({
    action: z.literal("attendance"),
    id,
    person: id,
    status: z.enum(attendance),
    reason: text,
    notes: text,
  }),
  z.object({ action: z.literal("policy"), count: z.boolean() }),
]);
async function attachments(files: File[], store: Record<string, string>) {
  check(
    files.length <= 5 && files.reduce((n, f) => n + f.size, 0) <= 3000000,
    "Limite de 5 PDFs e 3 MB por envio.",
  );
  const entries: Attachment[] = [];
  for (const file of files) {
    const bytes = Buffer.from(await file.arrayBuffer());
    try {
      if (
        file.type !== "application/pdf" ||
        !file.name.toLowerCase().endsWith(".pdf") ||
        bytes.toString("ascii", 0, 5) !== "%PDF-" ||
        !bytes.subarray(-1024).includes("%%EOF")
      )
        throw Error();
      const doc = await PDFDocument.load(bytes, { throwOnInvalidObject: true });
      if (
        !doc.getPageCount() ||
        doc.context
          .enumerateIndirectObjects()
          .some(([, obj]) =>
            /\/(JavaScript|JS|Launch|EmbeddedFiles|OpenAction|RichMedia|XFA)\b/.test(
              String(obj),
            ),
          )
      )
        throw Error();
    } catch {
      throw new Problem(
        "Envie um PDF válido, sem senha ou conteúdo ativo.",
        400,
      );
    }
    const id = randomUUID();
    store[id] = bytes.toString("base64");
    entries.push({ id, name: file.name.slice(-160) });
  }
  return entries;
}
function record(s: State, u: User, t: Task, text: string) {
  t.history.unshift({ actor: u.id, at: new Date().toISOString(), text });
  const recipients = new Set([...t.people, t.creator]);
  if (t.stage === "Em revisão")
    for (const p of Object.values(s.users))
      if (canManage(p, t)) recipients.add(p.id);
  for (const person of recipients)
    if (
      visible(s.users[person], t) &&
      (person !== u.id || t.people.includes(person))
    )
      notify(s, person, text.slice(0, 120) + " · " + t.title, { task: t.id });
}
export async function mutate(sid: string, input: unknown, files: File[] = []) {
  const a = schema.parse(input);
  return transact(async (s, blobs) => {
    const u = current(s, sid),
      admin = u.role === "EXECUTIVE",
      now = new Date().toISOString();
    const active = Object.values(s.users).filter(
      (p) => p.id !== "root" && p.status === "ACTIVE",
    );
    const valid = (list: string[]) =>
      list.length && list.every((k) => active.some((p) => p.id === k));
    const grouped = (list: string[], groups: string[]) =>
      active
        .filter(
          (p) => list.includes(p.id) || p.teams.some((t) => groups.includes(t)),
        )
        .map((p) => p.id);
    check(!files.length || a.action === "task" || a.action === "send");
    switch (a.action) {
      case "task": {
        const t = a.id ? s.tasks.find((t) => t.id === a.id) : null;
        check(u.role !== "MEMBER" && (!a.id || (t && canManage(u, t))));
        check(!a.team || s.teams.includes(a.team), "Diretoria inválida.");
        check(valid(a.people), "Selecione ao menos um responsável ativo.");
        check(
          admin ||
            (u.teams.includes(a.team) &&
              a.people.every((k) => s.users[k].teams.includes(a.team))),
        );
        check(
          !a.project ||
            s.projects.some(
              (p) => p.id === a.project && (p.active || t?.project === p.id),
            ),
          "Projeto inválido.",
        );
        const fields = {
          title: a.title,
          description: a.description,
          people: a.people,
          team: a.team,
          project: a.project,
          priority: a.priority,
          due: a.due,
          links: a.links,
        };
        const docs = await attachments(files, blobs);
        if (t) {
          const changes = ["Tarefa editada"];
          if (t.team !== a.team)
            changes.push("diretoria · " + (a.team || "Executiva"));
          if (t.project !== a.project)
            changes.push(
              "projeto · " +
                (s.projects.find((p) => p.id === a.project)?.name || "Geral"),
            );
          if (docs.length)
            changes.push(
              "novos anexos · " + docs.map((f) => f.name).join(", "),
            );
          if (t.people.join() !== a.people.join()) {
            t.previousPeople = [
              ...new Set([...(t.previousPeople || []), ...t.people]),
            ];
          }
          if (t.people.join() !== a.people.join())
            changes.push(
              "responsáveis · " +
                a.people.map((k) => s.users[k].name).join(", "),
            );
          if (t.due !== a.due)
            changes.push("prazo · " + (a.due || "sem prazo"));
          if (t.priority !== a.priority)
            changes.push("prioridade · " + a.priority);
          Object.assign(t, fields);
          t.files.push(...docs);
          record(s, u, t, changes.join(" / "));
        } else {
          const task: Task = {
            ...fields,
            files: docs,
            id: randomUUID(),
            stage: "A fazer",
            created: now,
            creator: u.id,
            history: [],
          };
          s.tasks.unshift(task);
          record(s, u, task, "Nova tarefa");
        }
        break;
      }
      case "advance": {
        const t = s.tasks.find((t) => t.id === a.id);
        check(t && visible(u, t));
        const manager = canManage(u, t);
        if (a.op === "start") {
          check(t.stage === "A fazer");
          t.stage = "Em andamento";
        }
        if (a.op === "review") {
          check(t.stage === "Em andamento");
          t.stage = "Em revisão";
        }
        if (a.op === "approve" || a.op === "return") {
          check(manager && t.stage === "Em revisão");
          if (a.op === "return") {
            check(a.note, "Informe a devolutiva.");
            t.stage = "Em andamento";
          } else {
            t.stage = "Concluída";
            t.finished = now;
          }
        }
        if (a.op === "note") check(a.note, "Informe a atualização.");
        record(
          s,
          u,
          t,
          {
            start: "Em andamento",
            review: "Enviada para revisão",
            return: "Devolvida",
            approve: "Aprovada e concluída",
            note: "Atualização",
          }[a.op] + (a.note ? " · " + a.note : ""),
        );
        break;
      }
      case "seen":
        for (const n of s.notices)
          if (n.user === u.id && (!a.id || n.id === a.id)) n.read = true;
        break;
      case "read": {
        const m = s.messages.find((m) => m.id === a.id);
        check(m && Object.hasOwn(m.recipients, u.id));
        m.recipients[u.id] ??= now;
        for (const n of s.notices)
          if (n.message === a.id && n.user === u.id) n.read = true;
        break;
      }
      case "send": {
        check(admin);
        const dest = a.all
          ? active.map((p) => p.id)
          : grouped(a.people, a.teams);
        check(valid(dest), "Selecione destinatários ativos.");
        const id = randomUUID(),
          docs = await attachments(files, blobs);
        s.messages.unshift({
          id,
          sender: u.id,
          subject: a.subject,
          body: a.body,
          recipients: Object.fromEntries(dest.map((p) => [p, null])),
          at: now,
          files: docs,
        });
        for (const p of dest) {
          notify(
            s,
            p,
            (a.all ? "Comunicado" : "Mensagem") + " · " + a.subject,
            { message: id },
          );
          for (const f of docs)
            notify(s, p, "Documento · " + f.name, { message: id });
        }
        audit(s, u.id, id, "Mensagem enviada · " + a.subject);
        break;
      }
      case "meeting": {
        check(admin);
        const list =
          a.kind === "Geral"
            ? active.map((p) => p.id)
            : a.kind === "Diretoria"
              ? grouped([], [a.team])
              : a.people;
        check(valid(list), "Selecione participantes ativos.");
        const id = randomUUID();
        s.meetings.unshift({
          id,
          title: a.title,
          description: a.description,
          date: a.date,
          time: a.time,
          kind: a.kind,
          team: a.kind === "Diretoria" ? a.team : "",
          notes: a.notes,
          records: Object.fromEntries(
            list.map((k) => [
              k,
              {
                status: "Pendente",
                reason: "",
                notes: "",
                actor: u.id,
                at: now,
              },
            ]),
          ),
        });
        audit(s, u.id, id, "Reunião cadastrada · " + a.title);
        break;
      }
      case "attendance": {
        check(admin);
        const meeting = s.meetings.find((m) => m.id === a.id);
        check(meeting?.records[a.person]);
        const previous = meeting.records[a.person];
        meeting.records[a.person] = {
          actor: u.id,
          at: now,
          status: a.status,
          reason: a.reason,
          notes: a.notes,
        };
        audit(
          s,
          u.id,
          a.person,
          meeting.title +
            " · " +
            previous.status +
            " → " +
            a.status +
            " · " +
            a.reason +
            " " +
            a.notes,
        );
        break;
      }
      case "policy":
        check(admin);
        s.countExcused = a.count;
        audit(
          s,
          u.id,
          u.id,
          "Incluir justificadas no cálculo · " + (a.count ? "sim" : "não"),
        );
        break;
      case "team": {
        check(admin);
        check(
          !s.teams.some((t) => t.toLowerCase() === a.name.toLowerCase()),
          "Diretoria já cadastrada.",
        );
        if (a.previous) {
          check(s.teams.includes(a.previous));
          s.teams = s.teams.filter((t) => t !== a.previous);
          for (const p of Object.values(s.users))
            if (p.teams.includes(a.previous)) {
              p.teams = p.teams.map((t) => (t === a.previous ? a.name : t));
              p.override = true;
            }
          for (const t of [...s.tasks, ...s.meetings])
            if (t.team === a.previous) t.team = a.name;
        }
        s.teams.push(a.name);
        audit(s, u.id, u.id, "Diretoria · " + a.previous + " → " + a.name);
        break;
      }
      case "create":
      case "profile": {
        check(admin);
        check(
          a.teams.every((t) => s.teams.includes(t)) &&
            (a.role !== "DIRECTOR" || a.teams.length === 1),
          "Confira a diretoria. Diretores devem ter uma diretoria.",
        );
        const fields = {
          role: a.role,
          teams: a.teams,
          position: a.position,
          duty: a.duty,
          since: a.since,
          override: true,
        };
        if (a.action === "create") {
          check(
            !Object.values(s.users).some(
              (p) => p.name.toLowerCase() === a.name.toLowerCase(),
            ),
            "Já existe um cadastro com esse nome.",
          );
          const id = randomUUID();
          const person: User = {
            ...fields,
            id,
            name: a.name,
            status: "ACTIVE",
            local: true,
            pending: false,
          };
          s.users[id] = person;
          await issue(s, person);
          audit(s, u.id, id, "Cadastro criado");
        } else {
          const p = s.users[a.id];
          check(p && p.id !== u.id && p.id !== "root");
          const reset =
            p.role !== a.role ||
            (p.role === "DIRECTOR" && p.teams.join() !== a.teams.join());
          Object.assign(p, fields);
          revoke(s, p.id);
          if (reset) await issue(s, p);
          audit(
            s,
            u.id,
            p.id,
            "Perfil atualizado · " + a.role + " · " + a.teams.join(", "),
          );
        }
        break;
      }
      case "account": {
        const p = s.users[a.id];
        check(admin && p && p.id !== u.id && p.id !== "root");
        audit(
          s,
          u.id,
          p.id,
          {
            reveal: "Retirada única",
            reset: "Senha redefinida",
            revoke: "Sessões revogadas",
            ACTIVE: "Reativação",
            SUSPENDED: "Suspensão",
            BANNED: "Banimento",
          }[a.op] +
            " · " +
            a.reason,
        );
        if (a.op === "reveal") return { password: reveal(p) };
        revoke(s, p.id);
        if (a.op === "reset") await issue(s, p);
        else if (a.op !== "revoke") p.status = a.op;
        break;
      }
    }
    return { ok: true };
  });
}
