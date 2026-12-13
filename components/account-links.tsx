"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Install } from "./install";
export function AccountLinks() {
  const next = useSearchParams().get("next") || "";
  return (
    <div className="login-links mt-4 grid gap-2 text-center text-sm">
      <input type="hidden" name="next" form="login-form" value={next} />
      <Link href="/conta?recover">Esqueci minha senha</Link>
      <Link href="/conta">
        Ainda não tem acesso?{" "}
        <strong className="text-violet-300">Criar conta</strong>
      </Link>
      <Install />
    </div>
  );
}
