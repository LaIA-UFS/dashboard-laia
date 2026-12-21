import { syncAgenda } from "./agenda-sync.ts";
import { send } from "@vercel/queue";
import { readState } from "./store.ts";
import { startOf, endOf } from "./attendance.ts";
import { reconcile } from "./meet.ts";
import { syncSheet } from "./sheet.ts";
import { dispatch } from "./dispatch.ts";
import type { Meeting } from "./model.ts";

// A single chain per time slot. The daily jobs restart it after an outage.
export async function scheduleAgenda(immediate = false) {
  if (process.env.VERCEL_ENV !== "production" || !(await readState()).googleAgenda) return;
  const now = Date.now(), interval = 3 * 60000;
  const at = immediate ? now : (Math.floor(now / interval) + 1) * interval;
  await send("meet-attendance", { id: "agenda", at }, {
    delaySeconds: Math.ceil((at - now) / 1000), retentionSeconds: 3600,
    idempotencyKey: "calendar-" + at,
  });
}

const day = 86400000;
export function nextCheck(m: Meeting, now: number) {
  if (!m.monitor || !m.link || m.cancelled || now > endOf(m) + 2 * day) return;
  const at = Math.max(startOf(m) + 60000, m.next || 0, m.lease || 0);
  if (at > now + 3 * day || at > endOf(m) + 2 * day) return;
  return at;
}

export async function scheduleMeet(id?: string) {
  if (process.env.VERCEL_ENV !== "production") return;
  const s = await readState();
  if (!s.meetToken) return;
  const now = Date.now();
  for (const m of s.meetings) {
    if (id && m.id !== id) continue;
    const at = nextCheck(m, now);
    if (at === undefined) continue;
    await send(
      "meet-attendance",
      { id: m.id, at },
      {
        delaySeconds: Math.max(0, Math.ceil((at - now) / 1000)),
        retentionSeconds: 4 * 86400,
        idempotencyKey: [m.id, at, m.checked || 0].join("-"),
      },
    );
  }
}

export async function processMeeting({ id, at }: { id: string; at: number }) {
  if (process.env.VERCEL_ENV !== "production") return;
  if (id === "agenda") {
    if (!(await readState()).googleAgenda) return;
    await scheduleAgenda();
    await syncAgenda();
    await scheduleMeet();
    return;
  }
  const m = (await readState()).meetings.find((x) => x.id === id);
  if (!m || nextCheck(m, Date.now()) !== at) return;
  if (Date.now() < at) throw Error("Consulta antecipada");
  await reconcile(id, true);
  await scheduleMeet(id);
  const updated = (await readState()).meetings.find((x) => x.id === id);
  if (updated?.googleEvent && updated.sample && !m.sample) await scheduleAgenda(true);
  if (updated?.sample && updated.checked !== m.checked)
    await Promise.all([dispatch(), syncSheet()]);
}
