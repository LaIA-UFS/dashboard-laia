"use client";
import { ShieldCheck } from "lucide-react";
import { acceptable } from "@/lib/portal/password";
const levels = ["Aguardando senha", "Fraca", "Razoável", "Boa", "Forte"];
export function PasswordMeter({
  password,
  name,
}: {
  password: string;
  name: string;
}) {
  const length = password.trim().length,
    valid = acceptable(password, name);
  const score = !password
    ? 0
    : !valid
      ? 1
      : length >= 16 || (length >= 12 && new Set(password).size >= 10)
        ? 4
        : length >= 10
          ? 3
          : 2;
  const colors = ["#a6a5bb", "#fb91b2", "#b79aff", "#899fff", "#67e8f9"];
  return (
    <div className="grid gap-1.5 text-xs">
      <div className="flex items-center justify-between gap-1">
        <span className="text-slate-300">Força da senha</span>
        <span
          aria-live="polite"
          className="inline-flex items-center gap-1 font-medium"
          style={{ color: colors[score] }}
        >
          {score === 4 && <ShieldCheck size={14} />}
          {levels[score]}
        </span>
      </div>
      <div
        role="meter"
        aria-label="Força da senha"
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={score}
        aria-valuetext={levels[score]}
        className="grid grid-cols-4 gap-1.5"
      >
        {["#9261f6", "#706dff", "#448eff", "#48deef"].map((c, i) => (
          <span
            key={c}
            className="h-1.5 rounded-full transition-colors duration-300"
            style={{
              backgroundColor:
                i >= score ? "#ffffff18" : score === 1 ? colors[1] : c,
              boxShadow: score === 4 ? "0 0 10px " + c + "55" : "none",
            }}
          />
        ))}
      </div>
      <p className="text-slate-400">
        {password && length >= 8 && !valid
          ? "Evite seu nome, repetições e sequências previsíveis."
          : "Use pelo menos 8 caracteres, sem seu nome ou sequências previsíveis."}
      </p>
    </div>
  );
}
