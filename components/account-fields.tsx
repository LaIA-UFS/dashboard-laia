"use client";
import { useState } from "react";
import { Check, ChevronsUpDown, ShieldCheck } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "./ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Required } from "./portal/common";
import { acceptable } from "@/lib/portal/password";
const clean = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
export function MemberSelect({
  people,
  loading,
  value,
  select,
}: {
  people: string[];
  loading: boolean;
  value: string;
  select: (v: string) => void;
}) {
  const [open, toggle] = useState(false);
  return (
    <div className="grid min-w-0 gap-1">
      <label htmlFor="person">
        Nome completo
        <Required />
      </label>
      <input type="hidden" name="name" value={value} />
      <Popover open={open} onOpenChange={toggle}>
        <PopoverTrigger asChild>
          <button
            id="person"
            type="button"
            aria-expanded={open}
            disabled={loading || !people.length}
            className="flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-white/15 bg-background/40 px-3 text-left text-sm focus-visible:ring-2 focus-visible:ring-violet-400"
          >
            <span>
              {loading
                ? "Carregando integrantes…"
                : value || "Selecione seu nome"}
            </span>
            <ChevronsUpDown size={16} className="shrink-0 text-violet-300" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          className="w-[var(--radix-popover-trigger-width)] overflow-hidden rounded-xl border-violet-400/25 p-0 shadow-2xl"
          align="start"
          collisionPadding={12}
        >
          <Command
            className="h-auto max-h-[var(--radix-popover-content-available-height)]"
            filter={(n, q) =>
              clean(q)
                .split(/\s+/)
                .every((word) => clean(n).includes(word))
                ? 1
                : 0
            }
          >
            <CommandInput
              placeholder="Buscar por nome ou sobrenome"
              aria-label="Buscar integrante"
              className="text-base"
            />
            <CommandList className="max-h-[min(36dvh,18rem)]">
              <CommandEmpty>Nenhum integrante encontrado.</CommandEmpty>
              {people.map((n) => (
                <CommandItem
                  key={n}
                  value={n}
                  className="min-h-11 cursor-pointer gap-2 px-3 data-[selected=true]:bg-violet-500/20 data-[selected=true]:text-violet-100"
                  onSelect={() => {
                    select(n);
                    toggle(false);
                  }}
                >
                  {n}
                  {n === value && (
                    <Check size={16} className="ml-auto text-cyan-300" />
                  )}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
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
