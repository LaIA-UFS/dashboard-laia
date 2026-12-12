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
  sid: string;
  email: string;
  expiresAt: number;
  version: string;
}

function options(): SessionOptions {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("Configure SESSION_SECRET com pelo menos 32 caracteres.");
  const secure = process.env.APP_URL
    ? new URL(process.env.APP_URL).protocol === "https:"
    : process.env.NODE_ENV === "production";
  return {
    cookieName: SESSION_COOKIE,
    password: secret,
    ttl: SESSION_SECONDS,
    cookieOptions: { httpOnly: true, secure, sameSite: "strict", path: "/" },
  };
}

import { current, identity, Problem } from "../portal/accounts";
import { freshState } from "../portal/directory";
import { transact } from "../portal/store";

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
    return {
      sid: session.sid,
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
  return session?.user.role === "EXECUTIVE" ? session : null;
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
  session.sid = sid;
  session.expiresAt = expires;
  session.version = credentialVersion(process.env.ADMIN_PASSWORD_HASH ?? "");
  await session.save();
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
