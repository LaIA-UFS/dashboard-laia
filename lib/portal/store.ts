import { mkdirSync } from "node:fs";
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
export async function readState(trial?: string): Promise<State> {
  const value = await readValue("state", trial);
  return value === null ? initial() : JSON.parse(value);
}
type Blobs = Record<string, string | null>;
// Commit metadata, receipts and private files together only if the read version is still current.
async function save(s: State, files: Blobs, trial?: string) {
  const key = prefix(trial) + "state";
  const previous = s.rev++;
  const data = JSON.stringify(s);
  const remove: string[] = [],
    pairs: string[] = [];
  for (const [k, v] of Object.entries(files))
    if (v === null) remove.push(prefix(trial) + k);
    else pairs.push(prefix(trial) + k, v);
  if (getResponseStoreConfig()) {
    const script =
      "local r=redis.call('GET',KEYS[1]); if (r and cjson.decode(r).rev or 0)~=tonumber(ARGV[1]) then return 0 end; redis.call('MSET',KEYS[1],unpack(ARGV,2)); if #KEYS>1 then redis.call('DEL',unpack(KEYS,2)) end; return 1";
    return (
      (await redis([
        "EVAL",
        script,
        1 + remove.length,
        key,
        ...remove,
        previous,
        data,
        ...pairs,
      ])) === 1
    );
  }
  const conn = local();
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
    const s = await readState(trial);
    const before = JSON.stringify(s);
    const files: Blobs = {};
    const result = await fn(s, files);
    if (before === JSON.stringify(s) || (await save(s, files, trial)))
      return result;
  }
  throw Error("Conflito de gravação");
}
