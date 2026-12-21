import { defaults } from "./model.ts";
import { eligible, update, applySample, endOf } from "./attendance.ts";
import { ledger, preserve, refreshScores } from "./performance.ts";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { PDFDocument } from "pdf-lib";
import { audit, check, current, Problem, revoke } from "./accounts.ts";
import { transact } from "./store.ts";
import { manages } from "./calendar.ts";
import { linkEvent, meetLink } from "./meeting-event.ts";
import { notify, visible, reminders } from "./access.ts";
import {
  attendance,
  canRecordAttendance,
  priorities,
  canManage,
  canDeleteTask,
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
const advance = z.coerce.number().int().min(0).max(30).default(0);
const instant = z
  .string()
  .regex(/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/)
  .refine((s) => date.safeParse(s.slice(0, 10)).success);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("deleteTask"), id }),
  z.object({ action: z.literal("removeCompleted"), id, person: id }),
  z.object({ action: z.literal("deleteEvent"), id }),
  z.object({
    action: z.literal("event"),
    id: id.optional(),
    title,
    description: text,
    kind: z.enum(["Evento", "Reunião", "Atividade"]),
    team: team.min(1),
    project: z.union([id, z.literal("")]),
    start: instant,
    end: instant,
    place: text,
    link: z.union([
      z.literal(""),
      z
        .string()
        .url()
        .max(1024)
        .regex(/^https?:\/\//i),
    ]),
    notes: text,
    people: ids,
    groups: teams,
    all: z.boolean(),
    advance,
    remove: ids.default([]),
  }),
  z.object({ action: z.literal("deleteMessage"), id }),
  z.object({ action: z.literal("approval"), id, approve: z.boolean() }),
  z.object({
    action: z.literal("account"),
    id,
    op: z.enum(["revoke", "ACTIVE", "SUSPENDED", "BANNED"]),
    reason: text,
  }),

  z.object({
    action: z.literal("task"),
    id: id.optional(),
    title,
    description: text.min(1),
    team,
    people: ids,
    project: z.union([id, z.literal("")]),
    priority: z.enum(priorities),
    time: z
      .union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), z.literal("")])
      .optional(),
    advance,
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
    action: z.literal("quality"),
    id,
    checks: z.array(z.boolean()).length(4),
  }),
  z.object({
    action: z.literal("advance"),
    id,
    op: z.enum([
      "start",
      "review",
      "return",
      "approve",
      "note",
      "cancel",
      "reopen",
    ]),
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
  z.object({ action: z.literal("readMessages"), ids: ids }),
  z.object({ action: z.literal("seen"), id: id.optional() }),
  z.object({
    action: z.literal("meeting"),
    title,
    description: text,
    date,
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    kind: z.enum([
      "Geral",
      "Diretoria",
      "Seleção",
      "Projeto",
      "Extraordinária",
      "Facultativa",
    ]),
    end: instant.optional(),
    link: z
      .string()
      .trim()
      .max(1024)
      .refine((v) => !v || !!meetLink(v))
      .transform(meetLink)
      .optional(),
    project: id.or(z.literal("")).optional(),
    monitor: z.boolean().default(true),
    optional: z.boolean().default(false),
    team,
    people: ids,
    notes: text,
  }),
  z.object({
    action: z.literal("attendance"),
    id,
    person: id,
    status: z.enum(attendance),
    reason: text.default(""),
    notes: text,
  }),
  z.object({
    action: z.literal("rules"),
    minimum: z.coerce.number().min(1).max(100),
    warning: z.coerce.number().int().positive().max(99),
    term: z.coerce.number().int().positive().max(100),
    reason: text.min(1),
  }),
  z.object({ action: z.literal("justify"), id, description: text.min(1) }),
  z.object({
    action: z.literal("review"),
    id,
    person: id,
    decision: z.enum(["Aprovada", "Rejeitada", "Complementar"]),
    feedback: text.min(1),
  }),
  z.object({
    action: z.literal("match"),
    id,
    key: z.string().regex(/^[\w-]+$/),
    person: id.or(z.literal("external")),
    remember: z.literal("on").optional(),
    reason: text.min(1),
  }),
  z.object({ action: z.literal("reprocess"), id, reason: text.min(1) }),
  z.object({ action: z.literal("cancelMeeting"), id, reason: text.min(1) }),
  z.object({
    action: z.literal("reschedule"),
    link: z
      .string()
      .trim()
      .max(1024)
      .refine((v) => !v || !!meetLink(v))
      .transform(meetLink)
      .optional(),
    id,
    reason: text.min(1),
    start: instant,
    end: instant,
    people: ids,
  }),
  z.object({ action: z.literal("policy"), count: z.boolean() }),
]);
async function attachments(
  files: File[],
  store: Record<string, string | null>,
) {
  check(
    files.length <= 5 && files.reduce((n, f) => n + f.size, 0) <= 3000000,
    "Limite de 5 arquivos e 3 MB por envio.",
  );
  const entries: Attachment[] = [];
  for (const file of files) {
    const bytes = Buffer.from(await file.arrayBuffer());
    try {
      if (["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
        const sharp = (await import("sharp")).default;
        const image = sharp(bytes, { limitInputPixels: 25000000 });
        check(
          ["jpeg", "png", "webp"].includes(
            (await image.metadata()).format || "",
          ),
        );
        const clean = await image
          .rotate()
          .resize({
            width: 2000,
            height: 2000,
            fit: "inside",
            withoutEnlargement: true,
          })
          .jpeg({ quality: 82 })
          .toBuffer();
        check(clean.length <= 3000000);
        const id = randomUUID();
        store[id] = clean.toString("base64");
        entries.push({
          id,
          name: file.name.slice(-150) + ".jpg",
          mime: "image/jpeg",
        });
        continue;
      }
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
        "Envie uma imagem válida ou um PDF, sem senha ou conteúdo ativo.",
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
export async function mutate(
  sid: string,
  input: unknown,
  files: File[] = [],
  trial?: string,
) {
  const a = schema.parse(input);
  const request = z
    .object({ request: z.string().uuid().optional() })
    .parse(input).request;
  return transact(async (s, blobs) => {
    const u = current(s, sid),
      admin = u.role === "EXECUTIVE",
      now = new Date().toISOString();
    if (["meeting", "attendance", "review", "rules", "match", "cancelMeeting",
         "reschedule", "reprocess", "policy"].includes(a.action))
      check(!trial && canRecordAttendance(u));
    const active = Object.values(s.users).filter(
      (p) =>
        p.id !== "root" && !p.local && !p.detached && p.status === "ACTIVE",
    );
    const valid = (list: string[]) =>
      list.length && list.every((k) => active.some((p) => p.id === k));
    const grouped = (list: string[], groups: string[]) =>
      active
        .filter(
          (p) => list.includes(p.id) || p.teams.some((t) => groups.includes(t)),
        )
        .map((p) => p.id);
    check(
      !files.length ||
        a.action === "justify" ||
        a.action === "event" ||
        a.action === "task" ||
        a.action === "send",
    );
    if (
      request &&
      (["justify", "review", "attendance", "match", "reprocess"].includes(
        a.action,
      ) ||
        a.action === "event" ||
        a.action === "send" ||
        a.action === "task" ||
        a.action === "meeting")
    ) {
      const key = u.id + "/" + request;
      if (s.requests?.[key]) return { ok: true };
      s.requests = Object.fromEntries(
        Object.entries(s.requests ?? {}).filter(
          ([, at]) => at > Date.now() - 86400000,
        ),
      );
      s.requests[key] = Date.now();
    }
    switch (a.action) {
      case "event":
      case "deleteEvent": {
        const old = s.events?.find((e) => e.id === a.id);
        check(
          u.role !== "MEMBER" &&
            (!a.id ||
              (old &&
                manages(u, old) &&
                (admin ||
                  old.people.every((k) =>
                    s.users[k]?.teams.includes(old.team),
                  )))),
        );
        if (a.action === "deleteEvent") {
          check(old);
          linkEvent(s, old.id, u.id, now);
          s.events = s.events?.filter((e) => e.id !== a.id);
          for (const f of old.files) blobs[f.id] = null;
          s.notices = s.notices.filter((n) => n.event !== old.id);
          audit(s, u.id, a.id, "Evento excluído");
          break;
        }
        const { action, id, remove, ...input } = a;
        check(
          action === "event" &&
            s.teams.includes(a.team) &&
            a.groups.every((g) => s.teams.includes(g)),
        );
        check(a.start < a.end, "O término deve ser posterior ao início.");
        check(
          !a.project ||
            s.projects.some(
              (p) => p.id === a.project && (p.active || old?.project === p.id),
            ),
        );
        check(
          a.all || grouped(a.people, a.groups).length,
          "Escolha ao menos um participante ou uma diretoria.",
        );
        check(!a.people.length || valid(a.people));
        const e = {
          ...input,
          id: id || randomUUID(),
          creator: old?.creator || u.id,
          files: [
            ...(old?.files || []).filter((f) => !remove.includes(f.id)),
            ...(await attachments(files, blobs)),
          ],
        };
        check(
          manages(u, e) &&
            (admin || e.people.every((k) => s.users[k].teams.includes(e.team))),
        );
        for (const f of old?.files || [])
          if (remove.includes(f.id)) blobs[f.id] = null;
        if (old && old.start !== e.start)
          s.notices = s.notices.filter((n) => n.event !== e.id);
        linkEvent(s, e.id, u.id, now, e);
        s.events = [e, ...(s.events || []).filter((x) => x.id !== id)];
        audit(s, u.id, e.id, old ? "Evento atualizado" : "Evento criado");
        break;
      }
      case "approval": {
        const c = s.claims?.find(
          (c) =>
            c.id === a.id && !c.reset && c.verified && c.expires > Date.now(),
        );
        check(admin);
        check(
          c && c.hash,
          "Solicitação já analisada ou expirada. Atualize as notificações.",
        );
        check(c.user !== u.id);
        const p = s.users[c.user];
        check(
          p &&
            !p.local &&
            !p.detached &&
            p.id !== "root" &&
            p.status === "ACTIVE" &&
            !p.email,
        );
        if (a.approve) {
          check(
            !Object.values(s.users).some(
              (x) =>
                x.email === c.email ||
                (x.change?.email === c.email && x.change.until > Date.now()),
            ),
          );
          revoke(s, p.id);
          p.email = c.email;
          p.hash = c.hash;
          p.pending = false;
          p.signedIn = false;
          delete p.lookup;
          delete p.delivery;
          // Entregar tarefas em aberto que aguardavam o primeiro e-mail verificado.
          for (const task of s.tasks) {
            if (
              task.cancelled ||
              task.stage === "Concluída" ||
              !task.people.includes(p.id)
            )
              continue;
            if (
              s.jobs?.some(
                (j) =>
                  j.user === p.id &&
                  j.task === task.id &&
                  j.status === "pending",
              )
            )
              continue;
            (s.jobs ??= []).push({
              id: randomUUID(),
              user: p.id,
              task: task.id,
              assigned: true,
              actor: task.creator,
              status: "pending",
              tries: 0,
              next: Date.now(),
            });
          }
        }
        s.claims = s.claims?.filter(
          (x) => x.id !== c.id && (!a.approve || x.user !== c.user),
        );
        audit(
          s,
          u.id,
          p.id,
          a.approve ? "Conta individual aprovada" : "Solicitação recusada",
        );
        break;
      }
      case "deleteMessage": {
        const m = s.messages.find((m) => m.id === a.id);
        check(m && m.sender === u.id);
        s.messages = s.messages.filter((x) => x.id !== a.id);
        const removed = new Set(
          s.notices.filter((n) => n.message === a.id).map((n) => n.id),
        );
        s.notices = s.notices.filter((n) => n.message !== a.id);
        s.jobs = s.jobs?.filter((j) => !j.notice || !removed.has(j.notice));
        for (const f of m.files)
          if (
            ![...s.messages, ...s.tasks].some((x) =>
              x.files.some((y) => y.id === f.id),
            )
          )
            blobs[f.id] = null;
        audit(s, u.id, m.id, "Mensagem excluída pelo autor");
        break;
      }
      case "deleteTask": {
        const t = s.tasks.find((task) => task.id === a.id);
        check(
          t && canDeleteTask(u, t),
          "Somente o autor com acesso de gestão pode excluir esta tarefa.",
        );
        preserve(s, t, u.id, now);
        if (!t.finished && !t.cancelled) t.cancelled = now;
        t.archived = now;
        const removed = new Set(
          s.notices.filter((n) => n.task === t.id).map((n) => n.id),
        );
        s.notices = s.notices.filter((n) => n.task !== t.id);
        s.jobs = s.jobs?.filter(
          (j) => j.task !== t.id && !(j.notice && removed.has(j.notice)),
        );
        t.history.push({
          actor: u.id,
          at: now,
          text: "Tarefa excluída pelo autor",
        });
        audit(s, u.id, t.id, "Tarefa excluída pelo autor · " + t.title);
        refreshScores(s);
        break;
      }
      case "removeCompleted": {
        const t = s.tasks.find((x) => x.id === a.id);
        check(
          t &&
            !t.archived &&
            canManage(u, t) &&
            !t.cancelled &&
            t.finished &&
            t.stage === "Concluída" &&
            t.people.includes(a.person) &&
            (!t.completedBy || t.completedBy.includes(a.person)),
          "Selecione uma entrega concluída da sua diretoria.",
        );
        t.completedBy ??= [...t.people];
        t.people = t.people.filter((id) => id !== a.person);
        if (!t.people.length) t.archived = now;
        s.notices = s.notices.filter(
          (n) => n.task !== t.id || (!t.archived && n.user !== a.person),
        );
        const text =
          "Tarefa concluída excluída da lista de " + s.users[a.person].name;
        t.history.push({ actor: u.id, at: now, text });
        audit(s, u.id, t.id, text);
        break;
      }
      case "task": {
        const t = a.id ? s.tasks.find((t) => t.id === a.id) : null;
        check(
          u.role !== "MEMBER" &&
            (!a.id || (t && !t.archived && canManage(u, t))),
        );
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
        if (a.project) {
          const roster = s.projects.find(
            (p) => p.id === a.project,
          )?.participants;
          check(
            a.people.every((id) => roster?.includes(id)),
            "Selecione apenas integrantes do projeto.",
          );
        }
        const fields = {
          title: a.title,
          description: a.description,
          people: a.people,
          team: a.team,
          project: a.project,
          priority: a.priority,
          advance: a.advance,
          due: a.due,
          time: a.due ? a.time || "" : "",
          links: a.links,
        };
        const docs = await attachments(files, blobs);
        const previous = t?.people ?? [];
        const relevant =
          !t ||
          t.description !== a.description ||
          t.due !== a.due ||
          (t.time || "") !== fields.time ||
          t.people.length !== a.people.length ||
          previous.some((p) => !a.people.includes(p));
        if (t && (t.due !== a.due || (t.time || "") !== fields.time))
          s.notices = s.notices.filter((n) => n.task !== t.id || !n.key);
        if (t) {
          check(!t.cancelled);
          const changed =
            t.due !== a.due ||
            (t.time || "") !== fields.time ||
            t.people.join() !== a.people.join() ||
            t.team !== a.team;
          if (changed) {
            check(
              !t.finished ||
                (admin && t.due === a.due && (t.time || "") === fields.time),
              "Reabra a tarefa para alterar o prazo. Somente a Executiva pode transferir uma tarefa concluída.",
            );
            check(
              admin || (!t.people.includes(u.id) && !a.people.includes(u.id)),
              "Alterações na própria atribuição exigem a Executiva.",
            );
            if (t.finished && !t.completedBy) t.completedBy = [...t.people];
            preserve(s, t, u.id, now);
            audit(
              s,
              u.id,
              t.id,
              "Alteração de prazo ou atribuição · " +
                t.due +
                " " +
                (t.time || "") +
                " → " +
                fields.due +
                " " +
                fields.time,
            );
          }
          const changes = ["Tarefa editada"];
          if ((t.time || "") !== fields.time)
            changes.push("horário · " + (fields.time || "fim do dia"));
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
        if (relevant)
          for (const user of a.people.filter((id) => s.users[id].email))
            (s.jobs ??= []).push({
              id: randomUUID(),
              user,
              task: t?.id ?? s.tasks[0].id,
              assigned: !previous.includes(user),
              actor: u.id,
              status: "pending",
              tries: 0,
              next: Date.now(),
            });
        break;
      }
      case "quality": {
        const t = s.tasks.find((t) => t.id === a.id);
        check(
          t &&
            !t.archived &&
            canManage(u, t) &&
            !t.people.includes(u.id) &&
            !t.completedBy?.includes(u.id) &&
            !t.cancelled &&
            t.stage === "Concluída" &&
            t.finished,
        );
        const entries = (ledger(s).reviews[t.id] ??= []);
        check(
          !entries.some((x) => x.at >= t.finished!),
          "Entrega já avaliada.",
        );
        t.evaluated = true;
        entries.push({ at: now, actor: u.id, checks: a.checks });
        audit(s, u.id, t.id, "Avaliação de entrega");
        record(
          s,
          u,
          t,
          "Qualidade · " +
            a.checks.filter(Boolean).length +
            "/4 critérios atendidos: " +
            a.checks.map((v) => (v ? "Sim" : "Não")).join(", "),
        );
        break;
      }
      case "advance": {
        const t = s.tasks.find((t) => t.id === a.id);
        check(t && !t.cancelled && visible(u, t));
        if (a.op !== "note") preserve(s, t, u.id, now);
        if (a.op === "cancel" || a.op === "reopen") {
          check(
            canManage(u, t) && !t.people.includes(u.id) && a.note,
            "Informe o motivo. A ação exige outro gestor.",
          );
          check((a.op === "reopen") === (t.stage === "Concluída"));
          if (a.op === "cancel") t.cancelled = now;
          else {
            t.stage = "Em andamento";
            delete t.evaluated;
            delete t.completedBy;
            delete t.finished;
            delete t.submitted;
          }
          audit(s, u.id, t.id, a.op + " · " + a.note);
        }
        const manager = canManage(u, t);
        if (a.op === "start") {
          check(t.stage === "A fazer");
          t.stage = "Em andamento";
        }
        if (a.op === "review") {
          check(t.stage === "Em andamento");
          t.stage = "Em revisão";
          t.submitted = now;
        }
        if (a.op === "approve" || a.op === "return") {
          check(manager && t.stage === "Em revisão");
          if (a.op === "return") {
            check(a.note, "Informe a devolutiva.");
            delete t.submitted;
            t.stage = "Em andamento";
          } else {
            t.stage = "Concluída";
            t.finished = now;
            t.completedBy = [...t.people];
          }
        }
        if (a.op === "note") check(a.note, "Informe a atualização.");
        record(
          s,
          u,
          t,
          {
            cancel: "Cancelada",
            reopen: "Reaberta",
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
        if (admin)
          for (const c of s.claims ?? []) {
            if (
              c.verified &&
              !c.reset &&
              c.expires > Date.now() &&
              (!a.id || a.id === c.id) &&
              !c.readBy?.includes(u.id)
            )
              (c.readBy ??= []).push(u.id);
          }
        for (const n of s.notices)
          if (n.user === u.id && (!a.id || n.id === a.id)) n.read = true;
        break;
      case "readMessages": {
        const wanted = new Set(a.ids);
        const messages = s.messages.filter((m) => wanted.has(m.id));
        check(
          messages.length === wanted.size &&
            messages.every((m) => Object.hasOwn(m.recipients, u.id)),
        );
        for (const m of messages) m.recipients[u.id] ??= now;
        for (const n of s.notices)
          if (n.user === u.id && n.message && wanted.has(n.message))
            n.read = true;
        break;
      }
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
        }
        if (!dest.includes(u.id))
          notify(s, u.id, "Mensagem enviada · " + a.subject, { message: id });
        audit(s, u.id, id, "Mensagem enviada");
        break;
      }
      case "meeting": {
        check(canRecordAttendance(u));
        check(!a.project || s.projects.some((p) => p.id === a.project));
        check(a.kind !== "Projeto" || a.project, "Selecione um projeto.");
        check(!a.link || a.end, "Informe o término.");
        check(!a.end || a.end > a.date + "T" + a.time, "Confira os horários.");
        check(
          !a.link ||
            !s.meetings.some(
              (m) =>
                !m.cancelled &&
                m.link === a.link &&
                m.date === a.date &&
                m.time === a.time,
            ),
          "Reunião já cadastrada.",
        );
        const list = a.people.length
          ? a.people
          : a.kind === "Geral"
            ? active.map((p) => p.id)
            : a.kind === "Diretoria"
              ? grouped([], [a.team])
              : a.people;
        check(valid(list), "Selecione participantes ativos.");
        const id = randomUUID();
        s.meetings.unshift({
          id,
          end: a.end,
          link: a.link,
          monitor: a.monitor,
          project: a.project,
          optional: a.optional || a.kind === "Facultativa",
          minimum: (s.rules ?? defaults).minimum,
          sync: a.link && a.monitor ? "Aguardando coleta" : undefined,
          title: a.title,
          description: a.description,
          date: a.date,
          time: a.time,
          kind: a.kind,
          team: a.team,
          notes: a.notes,
          records: Object.fromEntries(
            list.map((k) => [
              k,
              {
                status:
                  a.monitor && eligible(s.users[k], a.date)
                    ? "Pendente"
                    : "Não convocado",
                teams: s.users[k].teams,
                name: s.users[k].name,
                reason: "",
                notes: "",
                actor: u.id,
                at: now,
              },
            ]),
          ),
        });
        audit(s, u.id, id, "Reunião cadastrada · " + a.title, "attendance");
        break;
      }
      case "rules": {
        check(
          canRecordAttendance(u) && a.term > a.warning,
          "Confira os limites.",
        );
        const { minimum, term, warning } = a;
        audit(
          s,
          u.id,
          u.id,
          JSON.stringify(s.rules ?? defaults) +
            " → " +
            JSON.stringify({ minimum, term, warning }) +
            " · " +
            a.reason,
          "attendance",
        );
        s.rules = { minimum, term, warning };
        break;
      }
      case "match":
      case "cancelMeeting":
      case "reschedule":
      case "reprocess": {
        check(canRecordAttendance(u));
        const m = s.meetings.find((x) => x.id === a.id);
        check(m && !m.cancelled);
        const snapshot = () =>
          JSON.stringify([
            m.date,
            m.time,
            m.end,
            m.link,
            Object.keys(m.records),
            m.matches,
            m.cancelled,
            m.sync,
          ]);
        const before = snapshot();
        delete m.lease;
        if (a.action === "cancelMeeting") {
          m.cancelled = true;
          for (const k of Object.keys(m.records))
            update(
              s,
              m,
              k,
              u.id,
              a.reason,
              { status: "Não convocado", source: "Manual" },
              !!trial,
            );
        } else if (a.action === "reschedule") {
          if (a.link) m.link = a.link;
          check(
            !m.sample &&
              Object.values(m.records).every((r) => !r.history?.length) &&
              a.end > a.start &&
              (!m.link ||
                !s.meetings.some(
                  (x) =>
                    x.id !== m.id &&
                    !x.cancelled &&
                    x.link === m.link &&
                    x.date + "T" + x.time === a.start,
                )) &&
              valid(a.people) &&
              Object.values(m.records).every(
                (r) => r.status === "Pendente" || r.status === "Não convocado",
              ),
            "Corrija individualmente os registros consolidados.",
          );
          check(!m.eventId, "Edite a reunião no calendário.");
          m.date = a.start.slice(0, 10);
          m.time = a.start.slice(11);
          m.end = a.end;
          m.next = 0;
          m.records = Object.fromEntries(
            a.people.map((k) => [
              k,
              {
                name: s.users[k].name,
                teams: s.users[k].teams,
                status:
                  m.monitor !== false && eligible(s.users[k], m.date)
                    ? "Pendente"
                    : "Não convocado",
                at: now,
                actor: u.id,
                reason: "",
                notes: "",
              },
            ]),
          );
        } else if (a.action === "match") {
          check(!["__proto__", "constructor", "prototype"].includes(a.key));
          check(
            m.sample?.participants.some((p) => p.key === a.key) &&
              m.sample &&
              (a.person === "external" || Object.hasOwn(m.records, a.person)),
          );
          const account = m.sample.participants.find(
            (p) => p.key === a.key,
          )?.user;
          if (
            account &&
            s.meetLinks?.[account] &&
            s.meetLinks[account] !== a.person
          )
            delete s.meetLinks[account];
          if (a.remember && a.person !== "external") {
            check(
              account &&
                /^users\/[\w-]+$/.test(account) &&
                !Object.values(s.users).some(
                  (p) => p.googleId === account && p.id !== a.person,
                ),
              "Conta sem identificação ou já vinculada a outro perfil.",
            );
            (s.meetLinks ??= {})[account] = a.person;
            audit(
              s,
              u.id,
              a.person,
              "Vínculo de frequência confirmado · " + m.title,
              "attendance",
            );
          }
          (m.matches ??= {})[a.key] = a.person;
          delete m.stableSince;
          applySample(s, m, m.sample, Date.now());
          // Confira novamente as sessões após confirmar uma nova identidade.
          if (a.remember) m.next = Date.now() + 60000;
        } else {
          check(
            !trial &&
              m.link &&
              m.monitor &&
              endOf(m) <= Date.now() &&
              Date.now() - endOf(m) < 30 * 86400000,
            "Reunião fora da janela de coleta.",
          );
          m.next = 0;
          m.sync = "Na fila";
        }
        (m.changes ??= []).push({
          actor: u.id,
          at: now,
          reason: a.reason,
          before,
          after: snapshot(),
        });
        audit(s, u.id, m.id, a.action + " · " + a.reason, "attendance");
        break;
      }
      case "justify":
      case "review":
      case "attendance": {
        const m = s.meetings.find((x) => x.id === a.id);
        const k = a.action === "justify" ? u.id : a.person;
        check(
          m &&
            !m.cancelled &&
            m.monitor !== false &&
            Object.hasOwn(m.records, k),
        );
        const r = m.records[k];
        if (a.action === "justify") {
          check(
            !m.optional &&
              (r.status === "Ausente" ||
                r.request?.decision === "Complementar"),
          );
          for (const f of r.request?.files ?? []) blobs[f.id] = null;
          update(
            s,
            m,
            k,
            u.id,
            "Justificativa enviada",
            {
              status: "Justificativa em análise",
              source: "Revisão",
              request: {
                description: a.description,
                files: await attachments(files, blobs),
                at: now,
                feedback: "",
                decision: "Enviada",
              },
            },
            !!trial,
          );
        } else {
          check(canRecordAttendance(u));
          if (a.action === "review") {
            check(
              k !== u.id &&
                r.status === "Justificativa em análise" &&
                r.request?.decision === "Enviada",
            );
            update(
              s,
              m,
              k,
              u.id,
              a.feedback,
              {
                status:
                  a.decision === "Aprovada"
                    ? "Falta justificada"
                    : a.decision === "Rejeitada"
                      ? "Ausente"
                      : "Justificativa em análise",
                source: "Revisão",
                request: {
                  ...r.request,
                  decision: a.decision,
                  feedback: a.feedback,
                  at: now,
                },
              },
              !!trial,
            );
          } else {
            check(
              u.id !== k,
              "Outro responsável deve corrigir sua frequência.",
            );
            check(
              a.status !== "Justificativa em análise" &&
                r.status !== "Justificativa em análise",
            );
            check(
              a.status !== "Ausente" ||
                (!m.optional &&
                  r.status !== "Não convocado" &&
                  endOf(m) <= Date.now() &&
                  eligible(s.users[k], m.date)),
              "Ausência não elegível ou coleta pendente.",
            );
            check(
              !["Ausente", "Presente"].includes(a.status) ||
                !s.users[k].since ||
                s.users[k].since.split("/").reverse().join("-") <= m.date,
              "Data anterior ao ingresso.",
            );
            if (
              r.status === a.status &&
              r.reason === a.reason &&
              r.notes === a.notes
            )
              break;
            update(
              s,
              m,
              k,
              u.id,
              a.reason || a.notes || "Chamada manual",
              {
                status: a.status,
                source: "Manual",
                notes: a.notes,
                reason: a.reason,
              },
              !!trial,
            );
          }
        }
        break;
      }
      case "policy":
        check(admin && canRecordAttendance(u));
        s.countExcused = a.count;
        audit(
          s,
          u.id,
          u.id,
          "Incluir justificadas no cálculo · " + (a.count ? "sim" : "não"),
          "attendance",
        );
        break;
      case "account": {
        const p = s.users[a.id];
        check(
          admin &&
            p &&
            p.id !== u.id &&
            p.id !== "root" &&
            (!p.detached || a.op === "revoke"),
        );
        audit(
          s,
          u.id,
          p.id,
          {
            revoke: "Sessões revogadas",
            ACTIVE: "Reativação",
            SUSPENDED: "Suspensão",
            BANNED: "Banimento",
          }[a.op] +
            " · " +
            a.reason,
        );
        check(a.op !== "ACTIVE" || (!p.detached && !p.sourceBlock));
        revoke(s, p.id);
        if (a.op !== "revoke") {
          p.status = a.op;
          p.manualBlock = a.op !== "ACTIVE";
          if (p.manualBlock)
            s.claims = s.claims?.filter((c) => c.user !== p.id);
        }
        break;
      }
    }
    if (
      [
        "task",
        "advance",
        "quality",
        "attendance",
        "justify",
        "review",
        "cancelMeeting",
        "reschedule",
      ].includes(a.action) &&
      !(a.action === "advance" && a.op === "note")
    )
      refreshScores(s);
    if (["task", "meeting", "event", "advance"].includes(a.action))
      for (const person of active) reminders(s, person);
    return { ok: true };
  }, trial);
}
