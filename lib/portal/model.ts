export type Role = "EXECUTIVE" | "DIRECTOR" | "MEMBER";
export type Status = "ACTIVE" | "BANNED" | "SUSPENDED";
export interface Person {
  id: string;
  name: string;
  teams: string[];
  role: Role;
  position: string;
  duty: string;
  since: string;
  status: Status;
  pending: boolean;
  local?: boolean;
}
export interface User extends Person {
  hash?: string;
  delivery?: string;
  lookup?: string;
  override?: boolean;
  detached?: boolean;
}
export type EventRow = { actor: string; at: string; text: string };
export type Attachment = { id: string; name: string };
export const stages = [
  "A fazer",
  "Em andamento",
  "Em revisão",
  "Concluída",
] as const;
export const priorities = ["Baixa", "Média", "Alta", "Urgente"] as const;
export interface Task {
  id: string;
  creator: string;
  previousPeople?: string[];
  created: string;
  finished?: string;
  title: string;
  description: string;
  team: string;
  people: string[];
  project: string;
  priority: (typeof priorities)[number];
  stage: (typeof stages)[number];
  due: string;
  links: string[];
  files: Attachment[];
  history: EventRow[];
}
export interface Message {
  id: string;
  sender: string;
  subject: string;
  body: string;
  at: string;
  files: Attachment[];
  recipients: Record<string, string | null>;
}
export const attendance = [
  "Pendente",
  "Presente",
  "Ausente",
  "Falta justificada",
] as const;
export type RecordRow = {
  status: (typeof attendance)[number];
  reason: string;
  notes: string;
  actor: string;
  at: string;
};
export interface Meeting {
  id: string;
  title: string;
  description: string;
  date: string;
  time: string;
  kind: string;
  team: string;
  notes: string;
  records: Record<string, RecordRow>;
}
export type Notice = {
  id: string;
  user: string;
  at: string;
  read: boolean;
  text: string;
  task?: string;
  message?: string;
  key?: string;
};
export type ProjectRef = { id: string; name: string; active: boolean };
export interface State {
  rev: number;
  users: Record<string, User>;
  teams: string[];
  projects: ProjectRef[];
  sessions: Record<string, { user: string; expires: number }>;
  attempts: Record<string, { count: number; expires: number }>;
  used: string[];
  tasks: Task[];
  messages: Message[];
  notices: Notice[];
  meetings: Meeting[];
  audit: (EventRow & { target: string })[];
  countExcused: boolean;
}
export interface View {
  me: Person;
  people: Person[];
  names: Record<string, string>;
  teams: string[];
  projects: ProjectRef[];
  tasks: Task[];
  messages: Message[];
  notices: Notice[];
  meetings: Meeting[];
  audit: State["audit"];
  countExcused: boolean;
  unread: number;
}
export function stats(meetings: Meeting[], id: string, countExcused: boolean) {
  const rows = meetings.flatMap((m) => (m.records[id] ? [m.records[id]] : []));
  const [pending, present, absent, excused] = attendance.map(
    (status) => rows.filter((r) => r.status === status).length,
  );
  const total = present + absent + (countExcused ? excused : 0);
  return {
    called: rows.length,
    recorded: rows.length - pending,
    pending,
    present,
    absent,
    excused,
    rate: total
      ? ((100 * present) / total).toLocaleString("pt-BR", {
          maximumFractionDigits: 1,
        }) + "%"
      : "Indisponível",
  };
}
export function canManage(user: Person, t: Task) {
  return (
    user.role === "EXECUTIVE" ||
    (user.role === "DIRECTOR" && user.teams.includes(t.team))
  );
}
export function today() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
}
export const roles = {
  EXECUTIVE: "Diretoria Executiva",
  DIRECTOR: "Diretor",
  MEMBER: "Membro",
};
export const statuses = {
  ACTIVE: "Ativo",
  SUSPENDED: "Suspenso",
  BANNED: "Banido",
};
