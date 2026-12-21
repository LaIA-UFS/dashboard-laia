import type { Meeting } from "./model.ts";

// Conte cada integrante apenas uma vez mesmo com dispositivos simultâneos.
export function participation(m: Meeting, people: Set<string>) {
  const sample = m.sample;
  if (!sample || !m.matches) return [];
  const events = new Map<number, [string, number][]>();
  const add = (time: number, id: string, delta: number) => {
    if (!events.has(time)) events.set(time, []);
    events.get(time)!.push([id, delta]);
  };
  for (const p of sample.participants) {
    const id = m.matches[p.key];
    if (!id || !people.has(id)) continue;
    for (const [start, end] of p.intervals) {
      const a = Math.max(sample.start, start),
        b = Math.min(sample.end, end);
      if (a >= b) continue;
      add(a, id, 1);
      add(b, id, -1);
    }
  }
  if (!events.size) return [];
  const connected = new Map<string, number>();
  const ticks = new Set([sample.start, ...events.keys(), sample.end]);
  return [...ticks]
    .sort((a, b) => a - b)
    .map((time) => {
      for (const [id, delta] of events.get(time) ?? []) {
        const count = (connected.get(id) ?? 0) + delta;
        if (count) connected.set(id, count);
        else connected.delete(id);
      }
      return { time, online: connected.size };
    });
}
