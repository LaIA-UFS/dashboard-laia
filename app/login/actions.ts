"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { deliver } from "@/lib/portal/mail";
import { randomUUID } from "node:crypto";
import { authenticate, completeLogin, Problem } from "@/lib/portal/accounts";
import { createAdminSession, destroyAdminSession } from "@/lib/auth/session";

export interface LoginState {
  error: string;
  step?: "mail" | "setup" | "otp";
  token?: string;
  secret?: string;
  recovery?: string;
}

export async function login(
  _previous: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const requestHeaders = await headers();
  const client = `ip:${requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() || requestHeaders.get("x-real-ip") || "local"}`;
  let result;
  try {
    const token = formData.get("challenge");
    if (typeof token === "string") {
      if (!/^[a-f0-9]{64}$/.test(token)) return { error: "Reinicie o acesso." };
      const code = String(formData.get("code") ?? "").trim();
      await (await import("@/lib/portal/directory")).freshState();
      result = await completeLogin(token, code);
      if (!result)
        return {
          error:
            "Código inválido ou expirado. Tente novamente ou reinicie o acesso.",
          token,
          step:
            _previous.step === "mail"
              ? "mail"
              : _previous.step === "setup"
                ? "setup"
                : "otp",
        };
      if ("step" in result) return { error: "", ...result };
    } else {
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

      await (await import("@/lib/portal/directory")).freshState();
      result = await authenticate(email, password, client);
      if (!result) return { error: "E-mail ou senha inválidos." };
      if ("step" in result) {
        if (result.delivery)
          await deliver(
            result.delivery.to,
            "Confirmação de acesso ao LaIAMAP",
            "Use o código " +
              result.delivery.code +
              " em até cinco minutos para configurar seu autenticador. Não compartilhe o código. Se não iniciou este acesso, avise a diretoria.",
            "Abrir LaIAMAP",
            "/login",
            randomUUID(),
          );
        return { error: "", step: result.step, token: result.token };
      }
    }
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
  if (
    /^\/(tarefas|mensagens|calendario)\?id=[a-f0-9-]{32,36}$/.test(destination)
  )
    redirect(destination);
  redirect(result.role === "MEMBER" ? "/tarefas" : "/");
}

export async function logout() {
  await destroyAdminSession();
  redirect("/login");
}
