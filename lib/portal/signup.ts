import { randomUUID, createHmac, createHash } from "node:crypto";
import { z } from "zod";
import { check, Problem, revoke, audit } from "./accounts.ts";
import { transact, readState } from "./store.ts";
import {
  hashPassword,
  verifyPassword,
  ADMIN_EMAIL,
} from "../auth/credentials.ts";
import { deliver } from "./mail.ts";
import type { User } from "./model.ts";
function eligible(u: User) {
  return (
    u.id !== "root" &&
    !u.local &&
    !u.detached &&
    u.status === "ACTIVE" &&
    !u.email
  );
}
export async function accountDirectory() {
  const state = await readState();
  return Object.values(state.users)
    .filter(
      (u) =>
        eligible(u) &&
        !state.claims?.some(
          (claim) =>
            claim.user === u.id && !claim.reset && claim.expires > Date.now(),
        ),
    )
    .map((u) => u.name)
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
}
export async function limit(client: string) {
  const allowed = await transact((s) => {
    const now = Date.now();
    for (const [k, a] of Object.entries(s.attempts))
      if (a.expires <= now) delete s.attempts[k];
    const keys = [
      "signup:" + createHash("sha256").update(client).digest("hex"),
      "signup",
    ];
    if (keys.some((k, i) => s.attempts[k]?.count >= (i ? 80 : 8))) return false;
    for (const k of keys)
      (s.attempts[k] ??= { count: 0, expires: now + 300000 }).count++;
    return true;
  });
  if (!allowed)
    throw new Problem("Aguarde cinco minutos antes de tentar de novo.", 429);
}
export async function strong(password: string, name: string) {
  const simple = (s: string) =>
    s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const p = simple(password);
  check(
    password.trim().length >= 8 &&
      password.length <= 256 &&
      !/(senha|password|qwerty|123456|abcdef|laia|admin|^(..?.?.?)\1+$)/i.test(
        p,
      ) &&
      new Set(p).size >= 6 &&
      !simple(name)
        .split(/\s+/)
        .some((w) => w.length >= 3 && p.includes(w)),
    "Escolha uma senha com pelo menos 8 caracteres, sem partes do seu nome ou sequências previsíveis.",
  );
  const digest = createHash("sha1")
    .update(password)
    .digest("hex")
    .toUpperCase();
  const r = await fetch(
    "https://api.pwnedpasswords.com/range/" + digest.slice(0, 5),
    {
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    },
  );
  if (!r.ok) throw Error();
  const rows = await r.text();
  if (!/^[A-F0-9]{35}:\d+/m.test(rows)) throw Error();
  check(
    !rows
      .split("\n")
      .some(
        (row) =>
          row.startsWith(digest.slice(5) + ":") &&
          Number(row.split(":")[1]) > 0,
      ),
    "Esta senha apareceu em vazamentos. Escolha outra.",
  );
}
function token(id: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw Error();
  return createHmac("sha256", secret)
    .update("account:" + id)
    .digest("hex");
}
function normalizedName(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}
const data = z.object({
  name: z.string().trim().min(2).max(180).optional(),
  action: z.enum(["register", "recover", "confirm", "reset"]),
  email: z.string().trim().toLowerCase().email().max(254).optional(),
  password: z.string().min(8).max(256).optional(),
  repeat: z.string().max(256).optional(),
  code: z.string().length(64).optional(),
});
export async function accountRequest(input: unknown) {
  const { action, email, name, password, repeat, code } = data.parse(input);
  const state = await readState();
  const now = Date.now();
  const generic =
    "Se o endereço estiver cadastrado, enviaremos o link de recuperação.";
  if (action === "confirm" || action === "reset") {
    const reset = action === "reset";
    const c = state.claims?.find(
      (x) =>
        token(x.id) === code &&
        !x.verified &&
        x.reset === reset &&
        x.expires > now,
    );
    check(c && password, "Link inválido ou expirado.");
    const u = state.users[c.user];
    check(u && !u.detached && u.status === "ACTIVE");
    if (reset) {
      check(password === repeat, "As senhas não coincidem.");
      await strong(password, u.name);
    } else
      check(
        c.hash && (await verifyPassword(password, c.hash)),
        "Senha incorreta.",
      );
    const hash = reset ? await hashPassword(password) : undefined;
    await transact((s) => {
      const claim = s.claims?.find(
        (x) => x.id === c.id && !x.verified && x.expires > Date.now(),
      );
      const p = s.users[c.user];
      check(claim && p.status === "ACTIVE" && !p.detached);
      if (reset) {
        check(p.email === c.email && hash);
        p.hash = hash;
        revoke(s, p.id);
        s.claims = s.claims?.filter((x) => x.user !== p.id);
        audit(s, p.id, p.id, "Senha recuperada");
      } else {
        check(eligible(p));
        claim.verified = true;
        claim.expires = Date.now() + 7 * 86400000;
      }
    });
    return reset
      ? "Senha alterada. Entre novamente."
      : "E-mail confirmado. Aguarde a aprovação da Diretoria Executiva.";
  }
  check(email && email !== ADMIN_EMAIL, "Informe seu e-mail pessoal.");
  const reset = action === "recover";
  const candidates = Object.values(state.users).filter((p) =>
    reset
      ? p.email === email && p.status === "ACTIVE" && !p.detached
      : name && eligible(p) && normalizedName(p.name) === normalizedName(name),
  );
  if (reset && candidates.length !== 1) return generic;
  check(
    candidates.length === 1,
    "Selecione seu nome na lista. Se já tiver conta, use a recuperação de senha.",
  );
  const u = candidates[0];
  if (!reset) {
    check(
      !u.contact || u.contact === email,
      "Use o e-mail cadastrado na liga. Se necessário, solicite a atualização à Diretoria Executiva.",
    );
    check(password && password === repeat, "As senhas não coincidem.");
    await strong(password, u.name);
  }
  const hash = !reset && password ? await hashPassword(password) : undefined;
  const id = randomUUID();
  await transact((s) => {
    const p = s.users[u.id];
    s.claims = (s.claims ?? []).filter((x) => x.expires > Date.now());
    check(
      reset
        ? p.email === email
        : eligible(p) &&
            p.name === u.name &&
            (!p.contact || p.contact === email) &&
            !Object.values(s.users).some(
              (x) =>
                x.email === email ||
                (x.change?.email === email && x.change.until > Date.now()),
            ) &&
            !s.claims.some(
              (x) => !x.reset && (x.email === email || x.user === p.id),
            ),
      "Cadastro indisponível ou já solicitado.",
    );
    if (reset) s.claims = s.claims.filter((x) => x.user !== p.id || !x.reset);
    s.claims.push({
      id,
      user: u.id,
      email,
      hash,
      expires: Date.now() + 1800000,
      reset,
    });
  });
  const title = reset ? "Redefinir senha" : "Confirmar e-mail";
  try {
    await deliver(
      email,
      "[LaIAMAP] " + title,
      "Olá!\n\nEste link é válido por 30 minutos. Se não fez esta solicitação, ignore esta mensagem.",
      title,
      "/conta#" + (reset ? "reset" : "confirm") + "=" + token(id),
      id,
    );
  } catch {
    await transact((s) => {
      s.claims = s.claims?.filter((x) => x.id !== id);
    });
    throw new Problem(
      "Não foi possível enviar o e-mail institucional. Tente novamente mais tarde.",
      503,
    );
  }
  return reset
    ? generic
    : "Confirme seu e-mail pelo link enviado. Ele vale por 30 minutos. Em seguida, a Diretoria Executiva receberá seu pedido para análise.";
}
