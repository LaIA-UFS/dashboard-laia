"use client";
import type { ReactNode } from "react";
import { useIsMobile } from "@/hooks/use-mobile";

export function MobileChart<T>({
  data,
  label,
  value,
  children,
}: {
  data: T[];
  label: (row: T) => string;
  value: (row: T) => number;
  children: ReactNode;
}) {
  const mobile = useIsMobile();
  if (!data.length)
    return (
      <p className="rounded-lg border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
        Sem dados disponíveis para este indicador.
      </p>
    );
  if (!mobile) return children;
  const max = Math.max(...data.map(value), 1);
  return (
    <ul className="space-y-4" aria-label="Valores do gráfico">
      {data.map((row, i) => (
        <li key={i} className="space-y-1.5">
          <div className="flex items-start justify-between gap-3 text-sm">
            <span className="min-w-0 break-words leading-5">{label(row)}</span>
            <strong className="shrink-0 tabular-nums text-violet-200">
              {value(row).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}
            </strong>
          </div>
          <div
            aria-hidden="true"
            className="h-2 overflow-hidden rounded-full bg-secondary"
          >
            <div
              className="h-full rounded-full"
              style={{
                width: (100 * value(row)) / max + "%",
                backgroundColor: ["#7777ff", "#b66bf5", "#b4bffe"][i % 3],
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
