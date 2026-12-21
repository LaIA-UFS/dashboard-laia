"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authenticate, Problem } from "@/lib/portal/accounts";
import { createAdminSession, destroyAdminSession } from "@/lib/auth/session";

export interface LoginState {
  error: string;
}

export async function login(
  _previous: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const requestHeaders = await headers();
  const client = `ip:${requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() || requestHeaders.get("x-real-ip") || "local"}`;
  const email = formData.get("email");
  const password = formData.get("password");
  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    email.length > 254 ||
    !password ||
    password.length > 256
  ) {
    return { error: "E-mail ou senha inválidos." };
  }

  let result;
  try {
    await (await import("@/lib/portal/directory")).freshState();
    result = await authenticate(email, password, client);
    if (!result) return { error: "E-mail ou senha inválidos." };
    await createAdminSession(result.sid, result.expires);
  } catch (e) {
    return {
      error:
        e instanceof Problem
          ? e.message
          : "Acesso temporariamente indisponível.",
    };
  }
  const destination = String(formData.get("next") || "");
  if (destination === "/frequencia" || destination === "/frequencia?agenda=1" || destination === "/perfil?minhaFrequencia=1") redirect(destination);
  if (/^\/(tarefas|calendario)\?id=[a-f0-9-]{32,36}$/.test(destination))
    redirect(destination);
  redirect(result.role === "MEMBER" ? "/tarefas" : "/");
}

export async function logout() {
  await destroyAdminSession();
  redirect("/login");
}
