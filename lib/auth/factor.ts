import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { Secret, TOTP } from "otpauth";
import type { State, User } from "../portal/model.ts";
import { ADMIN_EMAIL } from "./credentials.ts";

type Factor = { sealed: string; recovery: string; counter: number };
type Challenge = {
  token: string;
  until: number;
  tries: number;
  binding: string;
  mail?: string;
  setup?: Factor;
};
export interface Factors {
  factors?: Record<string, Factor>;
  challenges?: Record<string, Challenge>;
}
function key() {
  const value = process.env.MFA_KEY;
  if (
    !value ||
    !/^[a-f0-9]{64}$/i.test(value) ||
    value === process.env.SESSION_SECRET
  )
    throw Error("Chave de autenticação indisponível");
  return Buffer.from(value, "hex");
}
function digest(...parts: string[]) {
  return createHmac("sha256", key())
    .update(JSON.stringify(parts))
    .digest("hex");
}
function matches(a: string, b: string) {
  return (
    a.length === 64 &&
    b.length === 64 &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
function bind(u: User) {
  return digest(
    "login",
    u.id,
    u.role,
    u.email ?? ADMIN_EMAIL,
    u.hash ?? process.env.ADMIN_PASSWORD_HASH ?? "",
  );
}
function seal(user: string, secret: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(Buffer.from("totp:" + user));
  return Buffer.concat([
    nonce,
    cipher.update(secret, "ascii"),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
}
function open(user: string, sealed: string) {
  const raw = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  decipher.setAAD(Buffer.from("totp:" + user));
  decipher.setAuthTag(raw.subarray(-16));
  return Buffer.concat([
    decipher.update(raw.subarray(12, -16)),
    decipher.final(),
  ]).toString("ascii");
}
export function beginFactor(s: State, u: User) {
  const to = u.id === "root" ? ADMIN_EMAIL : u.email;
  if (!to) throw Error("Conta sem e-mail confirmado");
  const token = randomBytes(32).toString("hex");
  const code = s.factors?.[u.id]
    ? undefined
    : randomInt(10000000, 100000000).toString();
  const now = Date.now();
  const challenges = (s.challenges ??= {});
  for (const [id, c] of Object.entries(challenges))
    if (c.until <= now) delete challenges[id];
  challenges[u.id] = {
    token: digest("challenge", token),
    until: now + 300000,
    tries: 0,
    binding: bind(u),
    mail: code ? digest("mail", token, code) : undefined,
  };
  return {
    token,
    step: code ? ("mail" as const) : ("otp" as const),
    delivery: code ? { to, code } : undefined,
  };
}
export function advanceFactor(
  s: State,
  token: string,
  code: string,
):
  | null
  | { step: "setup"; token: string; secret: string; recovery: string }
  | { user: User; enrolled: boolean } {
  if (!/^[a-f0-9]{64}$/.test(token) || code.length > 40) return null;
  const entry = Object.entries(s.challenges ?? {}).find(([, v]) =>
    matches(v.token, digest("challenge", token)),
  );
  if (!entry) return null;
  const [id, c] = entry,
    u = s.users[id],
    now = Date.now();
  if (
    !u ||
    u.role === "MEMBER" ||
    u.detached ||
    u.local ||
    u.pending ||
    u.status !== "ACTIVE" ||
    c.until <= now ||
    c.tries >= 5 ||
    !matches(c.binding, bind(u))
  )
    return null;
  c.tries++;
  const active = s.factors?.[id];
  if (c.mail || (!c.setup && active && code.length === 32)) {
    if (
      c.mail
        ? !matches(c.mail, digest("mail", token, code))
        : !active || !matches(active.recovery, digest("recovery", id, code))
    )
      return null;
    // A recovery attempt becomes effective only after the new authenticator is proven.
    const secret = new Secret({ size: 20 }).base32,
      recovery = randomBytes(16).toString("hex");
    const next = randomBytes(32).toString("hex");
    s.challenges![id] = {
      binding: c.binding,
      token: digest("challenge", next),
      tries: 0,
      until: now + 600000,
      setup: {
        sealed: seal(id, secret),
        counter: -1,
        recovery: digest("recovery", id, recovery),
      },
    };
    return { step: "setup" as const, token: next, secret, recovery };
  }
  const factor = c.setup ?? active;
  if (!factor || !/^\d{6}$/.test(code)) return null;
  const otp = new TOTP({
    secret: open(id, factor.sealed),
    digits: 6,
    period: 30,
  });
  const delta = otp.validate({ token: code, timestamp: now, window: 1 });
  if (delta === null) return null;
  const counter = Math.floor(now / 30000) + delta;
  if (counter <= factor.counter) return null;
  factor.counter = counter;
  (s.factors ??= {})[id] = factor;
  delete s.challenges![id];
  return { user: u, enrolled: !!c.setup };
}
