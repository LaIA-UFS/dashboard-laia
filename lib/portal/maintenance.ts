import { randomUUID } from "node:crypto";
import { maintenanceStore, transact } from "./store.ts";
import {
  date,
  day,
  measure,
  providerStats,
  recordCleanup,
  report,
  update,
} from "./capacity.ts";
import { inventory } from "./inventory.ts";
import { decryptArchive, encryptArchive } from "./vault.ts";
import { deliver, sendArchive } from "./mail.ts";
import { ADMIN_EMAIL } from "../auth/credentials.ts";

// This fallback must work even when Redis will no longer accept a single write.
export async function outageNotice() {
  if (
    process.env.VERCEL_ENV !== "production" ||
    ADMIN_EMAIL !== "laia@dcomp.ufs.br"
  )
    return;
  await deliver(
    ADMIN_EMAIL,
    "[LaIAMAP] Manutenção indisponível",
    "A rotina não pôde confirmar a manutenção. Confira o acesso ao Redis, as cotas e a última cópia completa antes de qualquer intervenção.",
    "Consultar painel",
    "/gestao",
    randomUUID(),
  );
}

export async function maintain(daily: boolean, now = Date.now()) {
  const db = maintenanceStore();
  const lease = now + 240000;
  const today = date(now);
  const job = await transact((s) => {
    const c = s.capacity;
    if (
      (c?.lease ?? 0) > now ||
      (!daily && now - (c?.lastCheck ?? 0) < 3600000)
    )
      return;
    const d = recordCleanup(s, now, 0);
    s.capacity!.lease = lease;
    return {
      backup: daily && d.backup !== "confirmado",
      previous: c?.samples.at(-1),
      minimum: Buffer.byteLength(JSON.stringify(s)),
    };
  });
  if (!job) return;
  try {
    const [info, official] = await Promise.all([
      db.run(["INFO"]).catch(() => ""),
      providerStats().catch(() => undefined),
    ]);
    const sample = measure(
      now,
      String(info),
      job.minimum,
      job.previous,
      official,
    );
    let result:
      | {
          bytes: number;
          orphans: number;
          trials: { count: number; bytes: number };
        }
      | undefined;
    let backup: string | undefined;
    if (job.backup) {
      try {
        const remaining = 9_800_000_000 - sample.traffic;
        if (remaining < 5_000_000) throw Error("Reserva de tráfego");
        const { archive, ...metrics } = await inventory(
          db,
          now,
          Math.min(60_000_000, remaining / 2),
        );
        result = metrics;
        sample.storage = Math.max(sample.storage, result.bytes);
        const encrypted = encryptArchive(archive);
        if (
          JSON.stringify(decryptArchive(encrypted)) !== JSON.stringify(archive)
        )
          throw Error("Cópia inválida");
        await sendArchive(encrypted, today);
        backup = "confirmado";
      } catch {
        backup = "falhou ou excedeu o limite seguro";
      }
    }
    const notification = await transact((s) => {
      if (s.capacity?.lease !== lease) return;
      const d = recordCleanup(s, now, result?.trials.bytes ?? 0);
      if (result) {
        d.trials += result.trials.count;
        d.orphans = result.orphans;
      }
      if (backup) d.backup = backup;
      const c = update(s, sample);
      const weekly = daily && (!c.report || now - c.report >= 7 * day);
      const issue = !!((d.backup && d.backup !== "confirmado") || d.orphans);
      const actual = [95, 85, 75, 60].find((x) => c.ratio >= x / 100) ?? 0;
      const alert =
        actual > (c.observed ?? 0) ||
        c.mode > (c.notified ?? 0) ||
        (issue && c.alarm !== today);
      if (!weekly && !alert) return;
      return { weekly, issue, actual, mode: c.mode, text: report(c) };
    });
    if (notification) {
      if (ADMIN_EMAIL !== "laia@dcomp.ufs.br")
        throw Error("Caixa indisponível");
      const title = notification.weekly
        ? "Relatório semanal"
        : "Alerta de capacidade e backup";
      await deliver(
        ADMIN_EMAIL,
        "[LaIAMAP] " + title,
        notification.text,
        "Abrir gestão",
        "/gestao",
        randomUUID(),
      );
    }
    await transact((s) => {
      const c = s.capacity;
      if (c?.lease !== lease) return;
      if (notification) {
        if (notification.weekly) c.report = now;
        if (notification.issue) c.alarm = today;
        c.observed = Math.max(c.observed ?? 0, notification.actual);
        c.notified = Math.max(c.notified ?? 0, notification.mode);
      }
      delete c.lease;
    });
    console.info("portal.capacity", {
      daily,
      backup,
      estimated: sample.estimated,
      partial: sample.partial,
      orphans: result?.orphans,
      trials: result?.trials.count,
    });
    if (backup && backup !== "confirmado") throw Error("Cópia pendente");
  } catch {
    await transact((s) => {
      if (s.capacity?.lease === lease) delete s.capacity.lease;
    }).catch(() => {});
    throw Error("Manutenção incompleta");
  }
}
