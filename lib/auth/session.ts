import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getIronSession, type SessionOptions } from "iron-session";
import {
  ADMIN_EMAIL,
  credentialVersion,
  isValidAdminSession,
} from "./credentials";

export const SESSION_COOKIE = "laia-admin-session";
const SESSION_SECONDS = 8 * 60 * 60;

interface AdminSession {
  trialSid?: string;
  sid: string;
  email: string;
  expiresAt: number;
  version: string;
}

function options(): SessionOptions {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("Configure SESSION_SECRET com pelo menos 32 caracteres.");
  const secure =
    process.env.NODE_ENV === "production" ||
    process.env.APP_URL?.startsWith("https://") === true;
  return {
    cookieName: SESSION_COOKIE,
    password: secret,
    ttl: SESSION_SECONDS,
    cookieOptions: { httpOnly: true, secure, sameSite: "strict", path: "/" },
  };
}

import { current, identity, Problem } from "../portal/accounts";
import { freshState } from "../portal/directory";
import { transact, readState } from "../portal/store";
import { trialScope, switchTrial, previewSession } from "../portal/trial";

export const getSession = cache(async () => {
  const session = await getIronSession<AdminSession>(
    await cookies(),
    options(),
  );
  if (
    !session.sid ||
    !isValidAdminSession(
      session,
      credentialVersion(process.env.ADMIN_PASSWORD_HASH ?? ""),
    )
  )
    return null;
  const state = await freshState();
  try {
    if (session.trialSid) {
      const trial = trialScope(state, session.sid);
      const isolated = await readState(trial);
      const user = current(isolated, session.trialSid);
      const preview=previewSession(state,session.sid,isolated,session.trialSid);
      return {
        sid: session.trialSid,
        preview,
        user: { ...identity(user), trial: true },
        state: isolated,
        trial,
      };
    }
    return {
      sid: session.sid,
      trial: undefined,
      user: identity(current(state, session.sid)),
      state,
    };
  } catch (e) {
    if (e instanceof Problem) return null;
    throw e;
  }
});
export async function getAdminSession() {
  const session = await getSession();
  return session?.user.role === "EXECUTIVE" && !session.trial ? session : null;
}
export async function requireUser() {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}
export async function requireDashboard() {
  const session = await requireUser();
  if (session.user.role === "MEMBER") redirect("/tarefas");
  return session;
}
export async function requireAdmin() {
  const session = await requireDashboard();
  if (session.user.role !== "EXECUTIVE") redirect("/");
  return session;
}
export async function createAdminSession(sid: string, expires: number) {
  const session = await getIronSession<AdminSession>(
    await cookies(),
    options(),
  );
  session.email = ADMIN_EMAIL;
  delete session.trialSid;
  session.sid = sid;
  session.expiresAt = expires;
  session.version = credentialVersion(process.env.ADMIN_PASSWORD_HASH ?? "");
  await session.save();
}
export async function selectTrial(role: string) {
  const cookie = await getIronSession<AdminSession>(await cookies(), options());
  if (
    !cookie.sid ||
    !isValidAdminSession(
      cookie,
      credentialVersion(process.env.ADMIN_PASSWORD_HASH ?? ""),
    )
  )
    throw new Problem();
  cookie.trialSid = await switchTrial(
    await freshState(),
    cookie.sid,
    role,
    cookie.trialSid,
  );
  await cookie.save();
}
export async function destroyAdminSession() {
  const session = await getIronSession<AdminSession>(
    await cookies(),
    options(),
  );
  const sid = session.sid;
  if (sid)
    await transact((s) => {
      delete s.sessions[sid];
      s.subscriptions = s.subscriptions?.filter((p) => p.sid !== sid);
    });
  session.destroy();
}
