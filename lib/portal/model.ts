export type Role = "EXECUTIVE" | "DIRECTOR" | "MEMBER";
export type Status = "ACTIVE" | "BANNED" | "SUSPENDED" | "DETACHED";
export interface Person {
  trial?: boolean;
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
  googleId?: string;
  googleEmail?: string;
  change?: { email: string; hash: string; until: number; tries: number };
  contact?: string;
  sourceBlock?: boolean;
  email?: string;
  signedIn?: boolean;
  hash?: string;
  delivery?: string;
  lookup?: string;
  override?: boolean;
  detached?: boolean;
  manualBlock?: boolean;
}
export type EventRow = { actor: string; at: string; text: string };
export type Attachment = { id: string; name: string; mime?: string };
export const stages = [
  "A fazer",
  "Em andamento",
  "Em revisão",
  "Concluída",
] as const;
export const priorities = ["Baixa", "Média", "Alta", "Urgente"] as const;
export const criteria = [
  "Todos os itens solicitados foram entregues",
  "Arquivos e links estão acessíveis",
  "Formato e padrões solicitados foram respeitados",
  "Verificações previstas foram aprovadas",
];
export interface Task {
  archived?: string;
  evaluated?: boolean;
  id: string;
  creator: string;
  previousPeople?: string[];
  created: string;
  finished?: string;
  submitted?: string;
  completedBy?: string[];
  cancelled?: string;
  title: string;
  description: string;
  team: string;
  people: string[];
  project: string;
  priority: (typeof priorities)[number];
  stage: (typeof stages)[number];
  time?: string;
  advance?: number;
  due: string;
  links: string[];
  files: Attachment[];
  history: EventRow[];
}
export function canPublishNews(user: Person) {
  return user.status === "ACTIVE" && !user.pending && !user.trial && !user.local &&
    user.id !== "root" && !(user as User).detached &&
    (user.teams.includes("Marketing") || user.teams.includes("Exec") || user.role === "EXECUTIVE");
}

export function canRecordAttendance(user: Person) {
  if (user.id === "root" || user.local || user.trial || user.pending ||
      user.status !== "ACTIVE") return false;
  if (user.role === "EXECUTIVE")
    return user.position === "Presidente" && user.teams.includes("Exec");
  return user.role === "DIRECTOR" && user.position === "Diretor" &&
    user.teams.some((team) => ["DHO", "DOH", "RH", "Recursos Humanos"].includes(team));
}

export function attendancePath(user: Person) {
  return canRecordAttendance(user) ? "/frequencia" : "/perfil?minhaFrequencia=1";
}

export function canReceiveNotice(user: Person, key?: string) {
  if (!key?.startsWith("freq/") || canRecordAttendance(user)) return true;
  const parts = key.split("/");
  return parts[1] === "limite" ||
    (parts.length === 4 && parts[1] !== "termo" && parts[2] === user.id);
}
export const attendance = [
  "Pendente",
  "Presente",
  "Ausente",
  "Falta justificada",
  "Presença parcial",
  "Justificativa em análise",
  "Não convocado",
] as const;
export type RecordRow = {
  optionalInvite?: boolean;
  source?: "Meet" | "Manual" | "Revisão";
  teams?: string[];
  name?: string;
  first?: number;
  last?: number;
  duration?: number;
  percent?: number;
  request?: {
    description: string;
    files: Attachment[];
    decision: string;
    feedback: string;
    at: string;
  };
  history?: {
    actor: string;
    at: string;
    before: string;
    after: string;
    reason: string;
  }[];
  status: (typeof attendance)[number];
  reason: string;
  notes: string;
  actor: string;
  at: string;
};
export type Rules = { minimum: number; warning: number; term: number };
export const defaults: Rules = { minimum: 75, warning: 3, term: 5 };
export type Sample = {
  conference: string;
  start: number;
  end: number;
  participants: {
    key: string;
    label: string;
    signedIn?: boolean;
    user?: string;
    intervals: [number, number][];
  }[];
};
export interface Meeting {
  googleEvent?: string;
  nativeMeet?: boolean;
  unmatched?: number;
  transcription?: "enabled" | "unavailable";
  setupNext?: number;
  attendanceSent?: number;
  minutesSent?: number;
  minutesLease?: number;
  minutesNext?: number;
  minutesStatus?: string;
  transcriptionError?: string;
  eventId?: string;
  resolved?: Record<string,string>;
  end?: string;
  link?: string;
  project?: string;
  optional?: boolean;
  monitor?: boolean;
  cancelled?: boolean;
  minimum?: number;
  sync?: string;
  next?: number;
  attempts?: number;
  lease?: number;
  checked?: number;
  sample?: Sample;
  original?: Sample;
  matches?: Record<string, string>;
  stableSince?: number;
  changes?: {
    actor: string;
    at: string;
    reason: string;
    before: string;
    after: string;
  }[];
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
export type CalendarEvent = {
  id: string;
  creator: string;
  title: string;
  description: string;
  kind: string;
  team: string;
  project: string;
  start: string;
  end: string;
  place: string;
  link: string;
  notes: string;
  people: string[];
  groups: string[];
  all: boolean;
  advance: number;
  files: Attachment[];
  source?: "meeting" | "project" | "task";
  stage?: string;
};
export type Notice = {
  event?: string;
  id: string;
  user: string;
  at: string;
  read: boolean;
  text: string;
  task?: string;
  message?: string;
  key?: string;
};
export type ProjectRef = {
  id: string;
  name: string;
  active: boolean;
  start?: string;
  end?: string;
  participants?: string[];
  stage?: string;
};

export type Claim = {
  id: string;
  user: string;
  email: string;
  hash?: string;
  expires: number;
  verified?: boolean;
  readBy?: string[];
  reset: boolean;
};
export type Subscription = {
  endpoint: string;
  keys: { auth: string; p256dh: string };
  user: string;
  sid: string;
};
export type Job = {
  id: string;
  user: string;
  next: number;
  tries: number;
  status: "pending" | "sent" | "failed";
  notice?: string;
  endpoint?: string;
  task?: string;
  actor?: string;
  reminder?: string;
  sentAt?: string;
  assigned?: boolean;
  attendanceMail?: string;
  attendanceKey?: string;
  absenceWarning?: boolean;
};
export interface State {
  capacity?: import("./capacity").Capacity;
  trialWrite?: number;
  finance?: {
    until: number;
    periods: Record<string,Record<string,{sent?:boolean;claimed?:number;used?:boolean;confirming?:number}>>;
  };
  attendeeKey?: string;
  recallKey?: string;
  recallJobs?: Record<string, { meeting: string; at: number; provider?: 'attendee'; bot?: string }>;
  meetLinks?: Record<string,string>;
  meetToken?: string;
  googleAgenda?: { worker?: string; since: number; settings: boolean; last?: number; error?: string; lease?: number };
  sheetLease?: number;
  sheetPending?: boolean;
  sheetAccess?: boolean;
  sheetResult?: { ok: boolean; message: string; at: number };
  rules?: Rules;
  performance?: import("./performance").Ledger;
  testProfiles?: Record<string, import("../forms/profile").ProfileAnswer>;
  claims?: Claim[];
  jobs?: Job[];
  subscriptions?: Subscription[];
  synced?: number;
  requests?: Record<string, number>;
  rev: number;
  users: Record<string, User>;
  teams: string[];
  projects: ProjectRef[];
  sessions: Record<string, { user: string; expires: number; preview?:string }>;
  attempts: Record<string, { count: number; expires: number }>;
  used: string[];
  tasks: Task[];
  notices: Notice[];
  events?: CalendarEvent[];
  meetings: Meeting[];
  audit: (EventRow & { target: string; scope?: "attendance" })[];
  countExcused: boolean;
}
export interface View {
  attendeeActive?: boolean;
  cloudMinutes?: boolean;
  rules?: Rules;
  meetConnected?: boolean;
  googleAgenda?: State["googleAgenda"];
  sheetAccess?: boolean;
  sheetResult?: State["sheetResult"];
  absenceWarnings?: Record<string, string>;
  approvals?: {
    id: string;
    name: string;
    email: string;
    position: string;
    read: boolean;
  }[];
  me: Person;
  people: Person[];
  names: Record<string, string>;
  teams: string[];
  projects: ProjectRef[];
  tasks: Task[];
  notices: Notice[];
  events?: CalendarEvent[];
  meetings: Meeting[];
  audit: State["audit"];
  countExcused: boolean;
  unread: number;
}
export function stats(meetings: Meeting[], id: string, countExcused: boolean) {
  const rows = meetings.flatMap((m) =>
    !m.cancelled &&
    !m.optional &&
    m.monitor !== false &&
    m.records[id] &&
    m.records[id].status !== "Não convocado"
      ? [m.records[id]]
      : [],
  );
  const [pending, present, absent, excused, partial, review] = attendance.map(
    (status) => rows.filter((r) => r.status === status).length,
  );
  const total = present + absent + (countExcused ? excused : 0);
  return {
    called: rows.length,
    partial,
    review,
    recorded: rows.length - pending - review,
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
export function canDeleteTask(user: Person,t: Task) {
  return !t.archived && t.creator === user.id && canManage(user,t);
}
export function canManage(user: Person, t: Task) {
  return (
    user.role === "EXECUTIVE" ||
    (user.role === "DIRECTOR" && user.teams.includes(t.team))
  );
}
export function overdue(t: Task, now = new Date()) {
  if (t.cancelled || !t.due || t.stage === "Concluída") return false;
  return (
    now.getTime() >
    Date.parse(
      t.due + "T" + (t.time ? t.time + ":00" : "23:59:59.999") + "-03:00",
    )
  );
}
export function today() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Maceio",
  }).format(new Date());
}
export const roles = {
  EXECUTIVE: "Diretoria Executiva",
  DIRECTOR: "Diretor",
  MEMBER: "Membro",
};
export const statuses = {
  DETACHED: "Desvinculado",
  ACTIVE: "Ativo",
  SUSPENDED: "Suspenso",
  BANNED: "Banido",
};
