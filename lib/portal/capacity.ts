import type { State } from "./model.ts";
export const day = 86400000;
export const limits = {
  commands: 500000,
  traffic: 10_000_000_000,
  storage: 250_000_000,
};
export type Sample = {
  at: number;
  commands: number;
  traffic: number;
  storage: number;
  estimated: boolean;
  partial: boolean;
  raw?: number[];
};
export type Capacity = {
  samples: Sample[];
  mode: number;
  forecast: number;
  ratio: number;
  days: Record<
    string,
    { reclaimed: number; trials: number; orphans?: number; backup?: string }
  >;
  observed?: number;
  notified?: number;
  period?: string;
  report?: number;
  alarm?: string;
  lease?: number;
  lastCheck?: number;
};
export const date = (at: number) => new Date(at).toISOString().slice(0, 10);
export const month = (at: number) => date(at).slice(0, 7);
const valid = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

export async function providerStats() {
  const {
    LAIA_METRICS_ID: id,
    LAIA_METRICS_EMAIL: email,
    LAIA_METRICS_KEY: key,
  } = process.env;
  if (!key || !email || !id || !/^[a-f0-9-]{36}$/i.test(id)) return;
  const r = await fetch(
    "https://api.upstash.com/v2/redis/stats/" + id + "?period=1h",
    {
      headers: {
        Authorization:
          "Basic " + Buffer.from(email + ":" + key).toString("base64"),
      },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    },
  );
  if (!r.ok) return;
  const data = await r.json();
  if (valid(data.total_monthly_requests) && valid(data.total_monthly_bandwidth))
    return {
      commands: data.total_monthly_requests,
      traffic: data.total_monthly_bandwidth,
    };
}

// INFO counters are cumulative, not a monthly bill. Keep deltas, flag gaps and restarts.
export function measure(
  at: number,
  info: string,
  minimum: number,
  prev?: Sample,
  official?: { commands: number; traffic: number },
): Sample {
  const get = (key: string) =>
    Number(new RegExp("^" + key + ":(\\d+)", "m").exec(info)?.[1]);
  const counters = [
    get("total_commands_processed"),
    get("total_net_input_bytes"),
    get("total_net_output_bytes"),
  ];
  const raw = counters.map((v) => (valid(v) ? v : -1));
  const same = prev && month(at) === month(prev.at);
  const prior = same ? prev : undefined;
  const storage = Math.max(minimum, get("used_memory") || prev?.storage || 0);
  if (official)
    return { at, storage, ...official, estimated: false, partial: false, raw };
  const base = prev?.raw;
  const ok = base && raw.every((v, i) => base[i] >= 0 && v >= base[i]);
  const delta = raw.map((v, i) =>
    base && base[i] >= 0 && v >= base[i] ? v - base[i] : 0,
  );
  return {
    at,
    storage,
    raw,
    estimated: true,
    partial: !ok || !!prior?.partial,
    commands: (prior?.commands ?? 0) + delta[0],
    traffic: (prior?.traffic ?? 0) + delta[1] + delta[2],
  };
}

export function recordCleanup(s: State, now: number, bytes: number) {
  const c = (s.capacity ??= {
    days: {},
    samples: [],
    forecast: 0,
    ratio: 0,
    mode: 0,
  });
  const d = (c.days[date(now)] ??= { reclaimed: 0, trials: 0 });
  d.reclaimed += bytes;
  return d;
}

export function update(s: State, x: Sample) {
  const c: Capacity = s.capacity ?? {
    days: {},
    samples: [],
    forecast: 0,
    ratio: 0,
    mode: 0,
  };
  if (c.period !== month(x.at)) {
    c.notified = 0;
    c.observed = 0;
    c.period = month(x.at);
  }
  const now = new Date(x.at);
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const history = c.samples.filter(
    (p) => p.at >= start && p.at < x.at && p.at >= x.at - 8 * day,
  );
  const prior = history.find(
    (p) => p.at >= x.at - 3 * day && p.at <= x.at - 6 * 3600000,
  );
  const predict = (key: "commands" | "traffic" | "storage") => {
    const rate = prior
      ? Math.max(0, x[key] - prior[key]) / (x.at - prior.at)
      : key === "storage"
        ? 0
        : x[key] / Math.max(day, x.at - start);
    return (x[key] + rate * (end - x.at)) / limits[key];
  };
  c.ratio = Math.max(
    x.commands / limits.commands,
    x.traffic / limits.traffic,
    x.storage / limits.storage,
  );
  c.forecast = Math.max(
    predict("commands"),
    predict("traffic"),
    predict("storage"),
  );
  // Only observed pressure can turn off non-essential polling.
  c.mode =
    c.ratio >= 0.95
      ? 95
      : c.ratio >= 0.85 || c.forecast >= 1
        ? 85
        : c.ratio >= 0.75 || c.forecast >= 0.9 || x.partial
          ? 75
          : c.ratio >= 0.6 || c.forecast >= 0.75
            ? 60
            : 0;
  const daily = history.filter(
    (p, i) => !i || date(history[i - 1].at) !== date(p.at),
  );
  c.samples = [...daily, x].slice(-11);
  c.lastCheck = x.at;
  for (const key of Object.keys(c.days))
    if (key < date(x.at - 8 * day)) delete c.days[key];
  s.capacity = c;
  return c;
}
export function pressure(s: State, now = Date.now()) {
  const c = s.capacity;
  if (!c) return 0;
  if (!c.lastCheck || now - c.lastCheck > 36 * 3600000)
    return Math.max(85, c.mode);
  return c.mode;
}
export function bulkBlocked(s: State) {
  const x = s.capacity?.samples.at(-1);
  return !!x && x.storage >= limits.storage * 0.95;
}
export function report(c: Capacity) {
  const x = c.samples.at(-1)!;

  const recent = Object.entries(c.days)
    .filter(([d]) => d >= date(x.at - 6 * day))
    .map(([, v]) => v);
  return [
    "LaIAMAP · " + date(x.at) + " (UTC)",
    x.estimated
      ? x.partial
        ? "Medição parcial. Os contadores mensais podem estar incompletos."
        : "Consumo mensal estimado por diferenças no Redis."
      : "Comandos e tráfego mensais informados pelo Upstash.",
    "Comandos: " +
      (x.partial && x.commands === 0 ? "sem medição" : x.commands) +
      " / " +
      limits.commands,
    "Tráfego: " +
      (x.partial && x.traffic === 0
        ? "sem medição"
        : (x.traffic / 1e6).toFixed(2) + " MB") +
      " / 10 GB",
    "Armazenamento estimado: " + (x.storage / 1e6).toFixed(2) + " MB / 250 MB",
    "Maior ocupação: " +
      (100 * c.ratio).toFixed(1) +
      "%. Projeção no fim do mês: " +
      (100 * c.forecast).toFixed(1) +
      "%.",
    "Modo: " +
      {
        0: "normal",
        60: "alerta",
        75: "reduzido",
        85: "econômico",
        95: "essencial",
      }[c.mode] +
      ".",
    "Últimos 7 dias: " +
      recent.reduce((n, d) => n + d.reclaimed, 0) +
      " bytes de dados temporários removidos, " +
      recent.reduce((n, d) => n + d.trials, 0) +
      " simulações removidas.",
    "Possíveis anexos órfãos preservados: " +
      (c.days[date(x.at)]?.orphans ?? "sem medição") +
      ".",
    "Backup de hoje: " +
      (c.days[date(x.at)]?.backup ?? "aguardando rotina diária") +
      ".",
  ].join("\n");
}
