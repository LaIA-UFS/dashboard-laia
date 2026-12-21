import { scheduled, reminderMail } from "./calendar.ts";
import { ADMIN_EMAIL } from "../auth/credentials.ts";
import { sendNotification } from "web-push";
import { transact, readState } from "./store.ts";
import { deliver } from "./mail.ts";
import { participates, visible } from "./access.ts";
import { attendancePath, canReceiveNotice, canRecordAttendance, defaults, stats, type State, type Job } from "./model.ts";

async function send(s: State, j: Job) {
  const u = s.users[j.user];
  if (!u || u.detached || u.status !== "ACTIVE") return "failed";
  const {warning,term}=s.rules??defaults;
 if(j.attendanceMail){
    if (!u.email || !canReceiveNotice(u, j.attendanceKey)) return "failed";
    // Avisos enfileirados antes da inclusão da chave.
    if (!j.attendanceKey && !canRecordAttendance(u) &&
        /^(Revisar primeiro termo|Avaliar medidas adicionais) · /.test(j.attendanceMail))
      return "failed";
 await deliver(u.email,"[LaIAMAP] Atualização de frequência",j.attendanceMail,"Consultar frequência",attendancePath(u),j.id);
 }else if (j.absenceWarning) {
    const to = u.email || u.contact;
    if (!to || stats(s.meetings, u.id, false).absent < warning) return "failed";
    await deliver(
      to,
      "[LaIAMAP] Aviso de frequência em reuniões",
      [
        "Olá, " + u.name.split(" ")[0] + "!",
        "",
        "Você atingiu a marca de "+warning+" faltas injustificadas em reuniões da LaIA.",
        "Ao acumular "+term+" faltas injustificadas, a diretoria avaliará o primeiro termo de alerta indisciplinar. Acima de "+term+" faltas, poderão ser adotadas medidas mais graves.",
        "",
        "Se houver algum erro no registro ou se precisar apresentar uma justificativa, procure a Diretoria de DHO ou a Diretoria Executiva.",
      ].join("\n"),
      "Acessar o LaIAMAP",
      attendancePath(u),
      j.id,
    );
  } else if (j.reminder) {
    const mail = reminderMail(s, u, j.reminder),
      to = u.email || u.contact;
    if (!mail || !to) return "failed";
    await deliver(to, mail.subject, mail.body, mail.button, mail.path, j.id);
  } else if (j.notice) {
    const n = s.notices.find(
      (n) => n.id === j.notice && n.user === u.id && !n.read,
    );
    const sub = s.subscriptions?.find(
      (p) =>
        p.endpoint === j.endpoint &&
        p.user === u.id &&
        s.sessions[p.sid]?.user === u.id &&
        s.sessions[p.sid].expires > Date.now(),
    );
    if (
      !sub ||
      !n || !canReceiveNotice(u, n.key) ||
      (n.key &&
        /^.+\/\d{4}-\d\d-\d\d\/\d{4}-\d\d-\d\d$/.test(n.key) &&
        !scheduled(s, u).some((x) => x.key === n.key)) ||
      (n.task && !s.tasks.some((t) => t.id === n.task && visible(u, t))) ||
      (n.message &&
        !s.messages.some((m) => m.id === n.message && participates(u, m)))
    )
      return "failed";
    const path = n.key?.startsWith("freq/")?attendancePath(u):n.event
      ? "/calendario?id=" + n.event
      : n.task
        ? "/tarefas?id=" + n.task
        : "/mensagens?id=" + n.message;
    await sendNotification(
      { endpoint: sub.endpoint, keys: sub.keys },
      JSON.stringify({ id: n.id, path }),
      {
        TTL: 300,
        timeout: 8000,
        topic: n.id.replaceAll("-", ""),
        vapidDetails: {
          subject: "mailto:" + ADMIN_EMAIL,
          publicKey: process.env.VAPID_PUBLIC_KEY!,
          privateKey: process.env.VAPID_PRIVATE_KEY!,
        },
      },
    );
  } else {
    const t = s.tasks.find((t) => !t.archived && t.id === j.task && t.people.includes(u.id));
    if (!t || t.cancelled || !u.email) return "failed";
    const project = s.projects.find((p) => p.id === t.project)?.name;
    const title = j.assigned ? "Nova tarefa atribuída" : "Tarefa atualizada";
    const body = [
      "Olá, " + u.name.split(" ")[0] + "!",
      "",
      j.assigned
        ? "Uma nova tarefa foi atribuída a você no LaIAMAP."
        : "Sua tarefa foi atualizada no LaIAMAP.",
      "",
      "Título: " + t.title,
      "Descrição: " + t.description,
      ...(project ? ["Projeto: " + project] : []),
      "Diretoria: " + (t.team || "Executiva"),
      "Responsável pela atribuição: " + s.users[j.actor || t.creator].name,
      "Prioridade: " + t.priority,
      "Prazo de entrega: " +
        (t.due
          ? t.due.split("-").reverse().join("/") +
            (t.time ? " às " + t.time + " (Brasília)" : "")
          : "Sem prazo"),
      "",
      "Acesse o LaIAMAP para consultar os detalhes, visualizar os arquivos anexados e acompanhar o andamento da tarefa.",
    ].join("\n");
    await deliver(
      u.email,
      "[LaIAMAP] " + title + " — " + t.title,
      body,
      "Visualizar tarefa",
      "/tarefas?id=" + t.id,
      j.id,
    );
  }
  return "sent";
}
async function batch() {
  const now = Date.now();
  const due = await transact((s) => {
    const jobs = (s.jobs ?? [])
      .filter((j) => j.status === "pending" && j.next <= now)
      .slice(0, 12);
    for (const j of jobs) {
      j.next = now + 180000;
      j.tries++;
    }
    return jobs;
  });
  if (!due.length) return 0;

  const results = new Map<string, { status: Job["status"]; gone?: boolean }>();
  for (let i = 0; i < due.length; i += 4) {
    const state = await readState();
    await Promise.all(
      due.slice(i, i + 4).map(async (j) => {
        try {
          results.set(j.id, { status: await send(state, j) });
        } catch (e) {
          const err = e as { statusCode?: number; responseCode?: number };
          const gone = !!j.notice && [404, 410].includes(err.statusCode ?? 0);
          results.set(j.id, {
            gone,
            status:
              gone || j.tries >= 5 || (err.responseCode ?? 0) >= 500
                ? "failed"
                : "pending",
          });
        }
      }),
    );
  }
  await transact((s) => {
    for (const j of s.jobs ?? []) {
      const r = results.get(j.id);
      if (!r || j.next !== now + 180000) continue;
      if (r.gone)
        s.subscriptions = s.subscriptions?.filter(
          (x) => x.endpoint !== j.endpoint,
        );
      j.status = r.status;
      if (j.status === "sent") j.sentAt = new Date().toISOString();
      j.next = Date.now() + 60000 * 2 ** (j.tries - 1);
      if (j.status !== "pending") delete j.endpoint;
    }
    s.jobs = s.jobs?.filter(
      (j) =>
        j.absenceWarning ||
        j.status === "pending" ||
        j.next > now - 7 * 86400000,
    );
  });
  return due.length;
}
export async function dispatch() {
  for (let i = 0; i < 30; i++) if ((await batch()) < 12) break;
}
