import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { getResponseStoreConfig } from "../forms/response-store.ts";
import { getNotionConfig } from "../notion/config.ts";
import type { State } from "./model.ts";
import type { DatabaseSync } from "node:sqlite";
import path from "node:path";

const prefix = (trial?: string) =>
  (process.env.VERCEL_ENV === "preview"
    ? "laia:preview:portal:v1:"
    : "laia:portal:v1:") +
  getNotionConfig().members +
  ":" +
  (trial ? "trial:" + trial + ":" : "");
let db: DatabaseSync | undefined;
function local() {
  if (
    process.env.VERCEL ||
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL
  )
    throw Error("Armazenamento indisponível");
  if (!db) {
    const sqlite = process.getBuiltinModule(
      "node:sqlite",
    ) as typeof import("node:sqlite");
    if (!process.env.LAIA_DB_PATH)
      mkdirSync(path.join(process.cwd(), "db"), { recursive: true });
    db = new sqlite.DatabaseSync(
      process.env.LAIA_DB_PATH ||
        path.join(process.cwd(), "db", "portal.sqlite"),
    );
    db.exec(
      "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS portal (id TEXT PRIMARY KEY, value TEXT NOT NULL)",
    );
  }
  return db;
}
async function redis(args: (string | number)[]) {
  const config = getResponseStoreConfig()!;
  const response = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + config.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
    redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error("Redis indisponível");
  const data = await response.json();
  if (data.error || !("result" in data)) throw Error("Falha de persistência");
  return data.result;
}
// Server-only access for scheduled maintenance. Never accept request-supplied commands.
export function maintenanceStore(){
 const config=getResponseStoreConfig();
 const members=getNotionConfig().members;
 if(process.env.VERCEL_ENV!=="production"||!config||!/^[a-f0-9]{32}$/i.test(members.replaceAll("-",""))||!/^[a-f0-9-]+$/i.test(members))throw Error("Manutenção indisponível");
 return {run:redis,portal:prefix(),forms:config.prefix+":"+members.replaceAll("-","").toLowerCase()+":"};
}
export async function readValue(
  id: string,
  trial?: string,
): Promise<string | null> {
  if (process.env.VERCEL_ENV === "preview") throw Error("Acesso indisponível na prévia");
  const key = prefix(trial) + id;
  if (getResponseStoreConfig()) return redis(["GET", key]);
  return (
    (local().prepare("SELECT value FROM portal WHERE id=?").get(key)
      ?.value as string) ?? null
  );
}
function initial(): State {
  return {
    rev: 0,
    users: {
      root: {
        id: "root",
        name: "Diretoria Executiva",
        position: "Administração",
        teams: ["Exec"],
        role: "EXECUTIVE",
        status: "ACTIVE",
        duty: "",
        since: "",
        pending: false,
      },
    },
    teams: [],
    projects: [],
    sessions: {},
    attempts: {},
    used: [],
    tasks: [],
    notices: [],
    meetings: [],
    audit: [],
    countExcused: true,
  };
}
// One short-lived, immutable serialization per process, never shared with trials.
// Redis must confirm the exact generation on EVERY read, including authentication.
type Snapshot = { raw: string; header: string };
let cached: (Snapshot & { key: string; url: string; until: number }) | undefined;
let expiry: NodeJS.Timeout | undefined;
const conditionalRead = `
local r=redis.call('GET',KEYS[1])
if not r then return false end
if string.sub(r,1,#ARGV[1])==ARGV[1] then return 1 end
return r`;

function remember(key: string, url: string, raw: string) {
  const header = raw.match(/^\{"rev":\d+,"_generation":"[a-f0-9-]{36}",/)?.[0];
  if (!header || raw.length > 8_000_000) return;
  clearTimeout(expiry);
  cached = { key, url, raw, header, until: Date.now() + 120000 };
  expiry = setTimeout(() => { cached = undefined; }, 120000);
  expiry.unref();
}
async function load(trial?: string): Promise<{ state: State; base?: Snapshot }> {
  const config = getResponseStoreConfig();
  if (process.env.VERCEL_ENV === "preview") throw Error("Acesso indisponível na prévia");
  if (!config && process.env.VERCEL_ENV === "production") throw Error("Armazenamento indisponível");
  const key = prefix(trial) + "state";
  const candidate = !trial && config && cached?.key === key && cached.url === config.url &&
    cached.until > Date.now() ? cached : undefined;
  const result = candidate ? await redis(["EVAL", conditionalRead, 1, key, candidate.header])
    : await readValue("state", trial);
  if (result === null && !candidate && (trial || process.env.VERCEL_ENV !== "production"))
    return { state: initial() };
  const raw = result === 1 && candidate ? candidate.raw : result;
  if (typeof raw !== "string") throw Error("Estado indisponível");
  const state = JSON.parse(raw);
  if (!Number.isSafeInteger(state?.rev) || state.rev < 0 || !state.users?.root)
    throw Error("Estado inválido");
  delete state._generation;
  if (config && !trial && result !== 1) remember(key, config.url, raw);
  return { state, base: !trial && cached?.key === key && cached.url === config?.url &&
    cached.raw === raw ? cached : undefined };
}
export async function readState(trial?: string): Promise<State> {
  return (await load(trial)).state;
}

// Keep the original JSON format. Lua copies the unchanged UTF-8 byte ranges
// from the validated generation, without round-tripping arrays through cjson.
function delta(base: Snapshot, raw: string, header: string) {
  const a = Buffer.from(base.raw.slice(base.header.length));
  const b = Buffer.from(raw.slice(header.length));
  let left = 0, right = 0;
  const limit = Math.min(a.length, b.length);
  while (left < limit && a[left] === b[left]) left++;
  while (left && left < b.length && (b[left] & 192) === 128) left--;
  while (right < limit - left && a[a.length-1-right] === b[b.length-1-right]) right++;
  while (right && (b[b.length-right] & 192) === 128) right--;
  return [base.header, header, left, right, b.subarray(left, b.length-right).toString()];
}
const commit = `
local r=redis.call('GET',KEYS[1])
if (r and cjson.decode(r).rev or 0)~=tonumber(ARGV[1]) then return 0 end
local data=ARGV[6]
if ARGV[2]~='' then
  if not r or string.sub(r,1,#ARGV[2])~=ARGV[2] then return 0 end
  data=ARGV[3]..string.sub(r,#ARGV[2]+1,#ARGV[2]+tonumber(ARGV[4]))..data..string.sub(r,#r-tonumber(ARGV[5])+1)
end
if cjson.decode(data).rev~=tonumber(ARGV[1])+1 then return 0 end
redis.call('MSET',KEYS[1],data,unpack(ARGV,7))
if #KEYS>1 then redis.call('DEL',unpack(KEYS,2)) end
return 1`;
type Blobs = Record<string, string | null>;
// Commit metadata, receipts and private files together only if the read version is still current.
async function save(s: State, files: Blobs, trial?: string, base?: Snapshot) {
  if (trial) s.trialWrite=Date.now();
  const key = prefix(trial) + "state";
  const previous = s.rev++;
  const remove: string[] = [],
    pairs: string[] = [];
  for (const [k, v] of Object.entries(files))
    if (v === null) remove.push(prefix(trial) + k);
    else pairs.push(prefix(trial) + k, v);
  const config = getResponseStoreConfig();
  if (config) {
    const { rev, ...body } = s;
    const header = `{"rev":${rev},"_generation":"${randomUUID()}",`;
    const raw = header + JSON.stringify(body).slice(1);
    const args = base ? delta(base, raw, header) : ["", "", 0, 0, raw];
    const ok = await redis(["EVAL", commit, 1 + remove.length, key, ...remove,
      previous, ...args, ...pairs]);
    if (ok === 1 && !trial) remember(key, config.url, raw);
    return ok === 1;
  }
  const conn = local();
  const data = JSON.stringify(s);
  conn.exec("BEGIN IMMEDIATE");
  try {
    const result =
      previous === 0
        ? conn
            .prepare("INSERT OR IGNORE INTO portal VALUES(?,?)")
            .run(key, data)
        : conn
            .prepare(
              "UPDATE portal SET value=? WHERE id=? AND json_extract(value,'$.rev')=?",
            )
            .run(data, key, previous);
    if (!result.changes) {
      conn.exec("ROLLBACK");
      return false;
    }
    for (let i = 0; i < pairs.length; i += 2)
      conn
        .prepare("INSERT OR REPLACE INTO portal VALUES(?,?)")
        .run(pairs[i], pairs[i + 1]);
    for (const k of remove)
      conn.prepare("DELETE FROM portal WHERE id=?").run(k);
    conn.exec("COMMIT");
    return true;
  } catch (error) {
    conn.exec("ROLLBACK");
    throw error;
  }
}
export async function transact<T>(
  fn: (s: State, files: Blobs) => Promise<T> | T,
  trial?: string,
) {
  for (let i = 0; i < 8; i++) {
    const { state: s, base } = await load(trial);
    const before = JSON.stringify(s);
    const files: Blobs = {};
    const result = await fn(s, files);
    if ((before === JSON.stringify(s) && !Object.keys(files).length) || (await save(s, files, trial, base)))
      return result;
  }
  throw Error("Conflito de gravação");
}
