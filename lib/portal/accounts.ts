import { beginFactor, advanceFactor } from "../auth/factor.ts";
import { createHmac, randomUUID } from "node:crypto";
import { verifyPassword, isAllowedEmail } from "../auth/credentials.ts";
import { transact } from "./store.ts";
import type { State, User, Person } from "./model.ts";
import type { RawMember, RawProject } from "../types.ts";

export class Problem extends Error {
  status: number;
  constructor(message = "Acesso negado.", status = 403) {
    super(message);
    this.status = status;
  }
}
export function check(ok: unknown, message?: string): asserts ok {
  if (!ok) throw new Problem(message, message ? 400 : 403);
}
function key(purpose: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw Error("Chave ausente");
  return createHmac("sha256", secret)
    .update("portal:" + purpose)
    .digest();
}
function lookup(value: string) {
  return createHmac("sha256", key("index")).update(value).digest("hex");
}
export function audit(s: State, actor: string, target: string, text: string) {
  s.audit.unshift({ actor, target, text, at: new Date().toISOString() });
}
export function revoke(s: State, id: string) {
  if (s.challenges) delete s.challenges[id];
  s.subscriptions = s.subscriptions?.filter((p) => p.user !== id);
  for (const [k, v] of Object.entries(s.sessions))
    if (v.user === id) delete s.sessions[k];
}
export function identity(u: User): Person {
  const {
    id,
    name,
    teams,
    role,
    position,
    duty,
    since,
    status,
    pending,
    local,
  } = u;
  return {
    id,
    name,
    teams,
    role,
    position,
    duty,
    since,
    status,
    pending,
    local,
  };
}
export function current(s: State, sid: string) {
  const session = s.sessions[sid];
  const u =
    session && session.expires > Date.now() ? s.users[session.user] : null;
  if (
    !u ||
    (u.role !== "MEMBER" && !session.verified) ||
    u.status !== "ACTIVE" ||
    u.pending ||
    u.detached ||
    u.local
  )
    throw new Problem("Sessão expirada.", 401);
  return u;
}
export async function authenticate(
  email: string,
  password: string,
  client: string,
) {
  const account = lookup("account:" + email.trim().toLowerCase());
  const k = lookup("ip:" + client);
  const allowed = await transact((s) => {
    const now = Date.now();
    for (const [id, a] of Object.entries(s.attempts))
      if (a.expires <= now) delete s.attempts[id];
    if (
      s.attempts[account]?.count >= 10 ||
      s.attempts[k]?.count >= 5 ||
      s.attempts.global?.count >= 30
    )
      return false;
    for (const id of [k, account, "global"])
      (s.attempts[id] ??= { count: 0, expires: now + 300000 }).count++;
    return true;
  });
  if (!allowed)
    throw new Problem("Muitas tentativas. Aguarde cinco minutos.", 429);
  const admin = process.env.ADMIN_PASSWORD_HASH;
  if (!admin || !password || password.length > 256) return null;
  return transact(async (s) => {
    const legacy = isAllowedEmail(email);
    const index = lookup(password);
    const u = legacy
      ? (Object.values(s.users).find((x) => !x.email && x.lookup === index) ??
        s.users.root)
      : Object.values(s.users).find(
          (x) => x.email === email.toLowerCase().trim(),
        );
    const valid = await verifyPassword(password, u?.hash ?? admin);
    if (
      !u ||
      (!u.hash && u.id !== "root") ||
      !valid ||
      u.pending ||
      u.detached ||
      u.status !== "ACTIVE" ||
      u.local
    )
      return null;
    if (u.role !== "MEMBER") {
      const factorKey = lookup("factor:" + u.id);
      const limit = (s.attempts[factorKey] ??= {
        count: 0,
        expires: Date.now() + 300000,
      });
      if (limit.count >= 5)
        throw new Problem(
          "Aguarde cinco minutos antes de tentar novamente.",
          429,
        );
      limit.count++;
      const challenge = beginFactor(s, u);
      clearAttempts(s, k, account);
      return challenge;
    }
    clearAttempts(s, k, account);
    return issue(s, u);
  });
}
function clearAttempts(s: State, k: string, account: string) {
  delete s.attempts[account];
  delete s.attempts[k];
  if (s.attempts.global)
    s.attempts.global.count = Math.max(0, s.attempts.global.count - 1);
}
export function completeLogin(token: string, code: string) {
  return transact((s) => {
    const result = advanceFactor(s, token, code);
    if (!result || "step" in result) return result;
    const u = result.user;
    if (result.enrolled) {
      revoke(s, u.id);
      audit(s, u.id, u.id, "Autenticador configurado");
    }
    delete s.attempts[lookup("factor:" + u.id)];
    return issue(s, u);
  });
}
function issue(s: State, u: User) {
  if (u.email) {
    u.signedIn = true;
    const exec = Object.values(s.users).filter(
      (x) =>
        x.id !== "root" &&
        !x.local &&
        x.status === "ACTIVE" &&
        x.role === "EXECUTIVE",
    );
    if (
      u.role === "EXECUTIVE" &&
      s.users.root.status === "ACTIVE" &&
      exec.length &&
      exec.every((x) => x.email && x.signedIn)
    ) {
      s.users.root.status = "SUSPENDED";
      revoke(s, "root");
      audit(s, u.id, "root", "Acesso coletivo encerrado");
    }
  }
  for (const [id, a] of Object.entries(s.sessions))
    if (a.expires <= Date.now()) delete s.sessions[id];
  const sid = randomUUID(),
    expires = Date.now() + 28800000;
  s.sessions[sid] = { user: u.id, expires, verified: u.role !== "MEMBER" };
  return { sid, expires, role: u.role };
}
export async function syncDirectory(
  members: RawMember[],
  projects: RawProject[],
  sid?: string,
) {
  return transact(async (s) => {
    const actor = sid ? current(s, sid) : s.users.root;
    check(actor.role === "EXECUTIVE");
    const source = new Set(members.map((m) => m.notionId));
    check(
      source.size === members.length && members.length > 0,
      "Confira a origem dos cadastros.",
    );
    for (const u of Object.values(s.users)) {
      if (!u.local && u.id !== "root" && !source.has(u.id) && !u.detached) {
        u.detached = true;
        if (u.status === "ACTIVE") u.status = "DETACHED";
        revoke(s, u.id);
        audit(s, actor.id, u.id, "Cadastro ausente na sincronização");
      }
    }
    for (const m of members) {
      const id = m.notionId!,
        name = m["Nome Completo"]!,
        position = m.Status || "Membro";
      check(id && name);
      const areas = m["Áreas de atuação"];
      const teams = (
        Array.isArray(areas) ? areas : areas ? [areas] : []
      ).filter((t) => t !== "Não Incluso");
      const detached = ![
        "Diretor",
        "Membro Efetivo",
        "Associado",
        "Secretária Geral",
        "Vice-presidente",
        "Presidente",
        "Membro",
      ].includes(m.Status || "");
      const role =
        position === "Diretor" && teams.length
          ? "DIRECTOR"
          : teams.includes("Exec") &&
              ["Presidente", "Vice-presidente", "Secretária Geral"].includes(
                position,
              )
            ? "EXECUTIVE"
            : "MEMBER";
      const old = s.users[id];
      if (!old) {
        const u: User = {
          id,
          name,
          position,
          teams,
          role,
          since: m.Entrada || "",
          duty: "",
          status: detached ? "DETACHED" : "ACTIVE",
          pending: true,
          detached,
        };
        s.users[id] = u;

        audit(s, actor.id, id, "Cadastro importado · " + position);
      } else {
        old.name = name;
        if (detached && !old.detached) {
          if (old.status === "ACTIVE") old.status = "DETACHED";
          revoke(s, id);
          audit(s, actor.id, id, "Desvinculado no Notion");
        }
        if (
          old.detached &&
          !detached &&
          (old.status === "SUSPENDED" || old.status === "DETACHED") &&
          !old.manualBlock
        )
          old.status = "ACTIVE";
        old.detached = detached;
        if (old.pending && !old.email) {
          delete old.hash;
          delete old.lookup;
          delete old.delivery;
        }
        {
          const changed = old.role !== role;
          if (changed || old.teams.join() !== teams.join()) {
            revoke(s, id);
            old.role = role;
            old.teams = teams;
            old.signedIn = false;
            if (!old.email) {
              old.pending = true;
              delete old.hash;
              delete old.lookup;
              delete old.delivery;
            }
            audit(s, actor.id, id, "Vínculo atualizado no Notion");
          }
          old.position = position;
          old.since = m.Entrada || "";
        }
      }
      const person = s.users[id];
      if (m.contact !== undefined) person.contact = m.contact;
      if (m.suspended || detached || person.sourceBlock) {
        if (person.status !== "BANNED" && !person.manualBlock)
          person.status = m.suspended
            ? "SUSPENDED"
            : detached
              ? "DETACHED"
              : "ACTIVE";
        if (person.status !== "ACTIVE") revoke(s, id);
        person.sourceBlock = !!m.suspended;
      }
    }
    s.claims = s.claims?.filter(
      (c) => c.expires > Date.now() && s.users[c.user]?.status === "ACTIVE",
    );
    s.teams = [
      ...new Set([
        ...s.teams,
        ...Object.values(s.users).flatMap((u) => u.teams),
      ]),
    ].sort();
    for (const p of s.projects) p.active = false;
    for (const p of projects) {
      const id = p.notionId!,
        name = p["Nome do Projeto"]!;
      check(id && name);
      const existing = s.projects.find((x) => x.id === id);
      const iso = (value: string | null) =>
        value?.split("/").reverse().join("-") || "";
      const fields = {
        id,
        name,
        active: true,
        start: iso(p["Data de Início"]),
        end: iso(p["Data de Encerramento"]),
        stage: p.Status || "",
        participants: p.participants || [],
      };
      if (existing) Object.assign(existing, fields);
      else s.projects.push(fields);
    }
    s.synced = Date.now();
    const users = Object.values(s.users).filter((u) => u.id !== "root");
    return {
      total: users.length,
      unique: new Set(users.map((u) => u.id)).size,
      active: users.filter((u) => u.status === "ACTIVE").map((u) => u.role),
      blocked: users.filter((u) => u.status !== "ACTIVE").length,
      projects: s.projects.filter((p) => p.active).length,
      teams: s.teams,
    };
  });
}
