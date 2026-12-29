import type { maintenanceStore } from "./store.ts";
import type { State } from "./model.ts";
import { day } from "./capacity.ts";
import {
  formKey,
  portalKey,
  documentKey,
  validate,
  type Archive,
} from "./vault.ts";
type DB = ReturnType<typeof maintenanceStore>;
async function scan(db: DB, prefix: string) {
  const keys = new Set<string>();
  let cursor = "0";
  for (let i = 0; i < 60; i++) {
    const page = await db.run([
      "SCAN",
      cursor,
      "MATCH",
      prefix + "*",
      "COUNT",
      200,
    ]);
    if (!Array.isArray(page) || !Array.isArray(page[1]))
      throw Error("Inventário inválido");
    for (const key of page[1])
      if (typeof key === "string" && key.startsWith(prefix)) keys.add(key);
    cursor = String(page[0]);
    if (cursor === "0") return [...keys];
  }
  throw Error("Inventário incompleto");
}
const removeTrial = `
local current=redis.call("GET",KEYS[1])
if not current then return 0 end
local s=cjson.decode(current)
if s.rev~=tonumber(ARGV[1]) or not s.trialWrite or s.trialWrite>tonumber(ARGV[2]) then return 0 end
for _,session in pairs(s.sessions) do if session.expires>tonumber(ARGV[3]) then return 0 end end
return redis.call("DEL",unpack(KEYS))`;
// Older simulations have no timestamp. Give them a full grace period from discovery.
const markTrial = `
local current=redis.call("GET",KEYS[1])
if not current then return 0 end
local s=cjson.decode(current)
if s.rev~=tonumber(ARGV[1]) or s.trialWrite then return 0 end
return redis.call("SET",KEYS[1],ARGV[2])`;
export async function cleanupTrials(db: DB, keys: string[], now: number) {
  let count = 0,
    bytes = 0;
  const groups = new Map<string, string[]>();
  for (const key of keys) {
    if (!key.startsWith(db.portal)) continue;
    const candidate = /^(trial:[a-f0-9]{64}:)(.*)$/.exec(
      key.slice(db.portal.length),
    );
    if (!candidate || !(candidate[2] === "state" || documentKey(candidate[2])))
      continue;
    const prefix = db.portal + candidate[1];
    const files = groups.get(prefix) ?? [];
    files.push(key);
    groups.set(prefix, files);
  }
  for (const [prefix, group] of [...groups].slice(0, 20)) {
    const key = prefix + "state";
    if (!group.includes(key) || group.length > 500) continue;
    const raw = await db.run(["GET", key]);
    if (!raw) continue;
    const s: State = JSON.parse(raw);
    if (
      !Number.isSafeInteger(s.rev) ||
      !s.sessions ||
      Object.values(s.sessions).some((x) => x.expires > now)
    )
      continue;
    if (!s.trialWrite) {
      await db.run([
        "EVAL",
        markTrial,
        1,
        key,
        s.rev,
        JSON.stringify({ ...s, rev: s.rev + 1, trialWrite: now }),
      ]);
    } else if (s.trialWrite <= now - 14 * day) {
      const files = group.filter((k) => k !== key);
      if (
        await db.run([
          "EVAL",
          removeTrial,
          1 + files.length,
          key,
          ...files,
          s.rev,
          now - 14 * day,
          now,
        ])
      ) {
        count++;
        bytes += Buffer.byteLength(raw);
      }
    }
  }
  return { count, bytes };
}
export async function inventory(db: DB, at: number, limit: number) {
  const first = await db.run(["GET", db.portal + "state"]);
  if (!first) throw Error("Base indisponível");
  if (Buffer.byteLength(first) > limit) throw Error("Limite de cópia");
  const state: State = JSON.parse(first);
  const all = await scan(db, db.portal);
  const trials = await cleanupTrials(db, all, at);
  const forms = await scan(db, db.forms);
  const keys = [
    ...all.filter(
      (k) => portalKey(k.slice(db.portal.length)) && k !== db.portal + "state",
    ),
    ...forms.filter((k) => formKey(k.slice(db.forms.length))),
  ];
  // No live sessions, browser push endpoints or pending login tokens in recovery copies.
  state.sessions = {};
  state.subscriptions = [];
  state.claims = [];
  state.attempts = {};
  for (const u of Object.values(state.users)) delete u.change;
  for (const j of state.jobs ?? []) delete j.endpoint;
  delete state.capacity;
  const archive: Archive = {
    at,
    portal: db.portal,
    forms: db.forms,
    entries: [[db.portal + "state", JSON.stringify(state)]],
  };
  let bytes = Buffer.byteLength(first);
  for (let i = 0; i < keys.length;) {
    const batch = keys.slice(i, i + (keys[i].startsWith(db.forms) ? 50 : 2));
    const values = await db.run(["MGET", ...batch]);
    if (!Array.isArray(values) || values.length !== batch.length)
      throw Error("Cópia incompleta");
    for (const [j, v] of values.entries()) {
      if (typeof v !== "string") throw Error("Dados alterados");
      bytes += Buffer.byteLength(v);
      if (bytes > limit) throw Error("Limite de cópia");
      archive.entries.push([batch[j], v]);
    }
    i += batch.length;
  }
  const current = await db.run(["GET", db.portal + "state"]);
  if (current !== first) throw Error("Base alterada");
  const orphans = validate(archive);
  return { archive, trials, bytes, orphans };
}
