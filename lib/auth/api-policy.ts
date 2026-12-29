import { unsealData } from "iron-session";
import { credentialVersion, isValidAdminSession } from "./credentials.ts";

// This boundary precedes the resource and live-session checks inside each handler.
const routes = new Map([
  ["GET /api/noticias", "public-news"],
  ["GET /api/financeiro/sincronizar", "cron"],
  ["GET /api/financeiro/repetir", "cron"],
  ["GET /api/financeiro", "session"],
  ["POST /api/financeiro/confirmar", "payment-link"],
  ["POST /api/ouvidoria/acesso", "session"],
  ["POST /api/ouvidoria", "anonymous-ticket"],
  ["POST /api/blog", "session"],
  ["POST /api/conta", "account"],
  ["GET /api/meet", "oauth"],
  ["POST /api/meet/collect", "queue"],
  ["GET /api/manutencao", "cron"],
  ["GET /api/manutencao/repetir", "cron"],
  ["GET /api/entregas", "cron"],
  ["GET /api/entregas/retry", "cron"],
  ...[
    "POST /api/meet", "POST /api/meet/minutes", "GET /api/atualizacao",
    "GET /api/notion/status", "GET /api/avatar", "POST /api/teste",
    "GET /api/perfil", "POST /api/perfil", "GET /api/portal",
    "POST /api/portal", "POST /api/portal/push",
  ].map((key): [string, string] => [key, "session"]),
]);

export function apiPolicy(method: string, path: string) {
  return routes.get((method === "HEAD" ? "GET" : method) + " " + path) ?? "deny";
}

export async function validEnvelope(cookie?: string) {
  const password = process.env.SESSION_SECRET;
  const hash = process.env.ADMIN_PASSWORD_HASH;
  if (!cookie || !password || password.length < 32 || !hash) return false;
  try {
    const session = await unsealData<{ sid?: string }>(cookie, { password, ttl: 8 * 3600 });
    return typeof session.sid === "string" && !!session.sid &&
      isValidAdminSession(session, credentialVersion(hash));
  } catch {
    return false;
  }
}
