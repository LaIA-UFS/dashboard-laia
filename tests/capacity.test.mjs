import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { apiPolicy } from "../lib/auth/api-policy.ts";
import {
  measure,
  update,
  pressure,
  day,
  report,
  bulkBlocked,
  recordCleanup,
  providerStats,
} from "../lib/portal/capacity.ts";
import { cleanupTrials, inventory } from "../lib/portal/inventory.ts";
import {
  encryptArchive,
  decryptArchive,
  validate,
} from "../lib/portal/vault.ts";
import { recover } from "../scripts/recover-laia.mjs";
import { agendaInterval } from "../lib/portal/meet-queue.ts";
import { maintenanceStore } from "../lib/portal/store.ts";

const at = Date.UTC(2027, 0, 31, 21);
const sample = (commands, traffic = 0, storage = 0) =>
  measure(at, "", storage, undefined, { commands, traffic });
test("limiares e projeção usam a maior das cotas, sem retirar prioridade do Meet", () => {
  for (const [commands, mode, minutes] of [
    [120000, 0, 1],
    [300000, 60, 1],
    [375000, 75, 3],
    [425000, 85, 5],
    [475000, 95, 15],
  ]) {
    const state = { meetings: [] };
    update(state, sample(commands));
    assert.equal(pressure(state, at), mode);
    assert.equal(agendaInterval(state, at), minutes);
    state.meetings.push({ date: "2027-01-31", time: "18:15", link: "meet" });
    assert.equal(agendaInterval(state, at), 1);
  }
  assert.equal(update({}, sample(0, 9500000000)).mode, 95);
  const s = {};
  update(s, sample(0, 0, 240000000));
  assert.equal(bulkBlocked(s), true);
  assert.equal(
    update({}, { ...sample(100000), at: Date.UTC(2027, 0, 3) }).mode,
    85,
  );
  assert.equal(
    pressure({ capacity: { lastCheck: at, mode: 0 } }, at + 2 * day),
    85,
  );
});
test("INFO usa diferenças, distingue lacunas, reinícios e virada UTC", () => {
  const info = (n) =>
    "total_commands_processed:" +
    n +
    "\r\ntotal_net_input_bytes:" +
    n +
    "\r\ntotal_net_output_bytes:" +
    n +
    "\r\nused_memory:43";
  const a = measure(at, info(1000000), 0, undefined, {
    commands: 450000,
    traffic: 22,
  });
  const b = measure(at + 1000, info(1000023), 0, a);
  assert.equal(b.commands, 450023);
  assert.equal(b.traffic, 68);
  assert.equal(b.storage, 43);
  const c = measure(at + day, info(1000040), 0, b);
  assert.equal(c.commands, 17);
  assert.equal(c.traffic, 34);
  const d = measure(at + day + 1000, info(9), 0, c);
  assert.ok(d.partial);
  assert.equal(d.commands, 17);
  const state = {};
  recordCleanup(state, at, 124);
  const status = update(state, b);
  assert.match(report(status), /124 bytes/);
  status.notified = 95;
  update(state, c);
  assert.equal(status.notified, 0);
  assert.equal(measure(at, "", 30).partial, true);
  assert.equal(
    measure(at, "total_commands_processed:1000025", 0, b).commands,
    450025,
  );
});
test("rotas internas fechadas, sem acesso da prévia nem exposição de métricas", async (t) => {
  for (const path of ["/api/manutencao", "/api/manutencao/repetir"]) {
    assert.equal(apiPolicy("GET", path), "cron");
    assert.equal(apiPolicy("POST", path), "deny");
  }
  process.env.VERCEL_ENV = "preview";
  assert.throws(() => maintenanceStore());
  Object.assign(process.env, {
    LAIA_METRICS_ID: randomUUID(),
    LAIA_METRICS_EMAIL: "admin@example.invalid",
    LAIA_METRICS_KEY: "fake",
  });
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.ok(url.startsWith("https://api.upstash.com/v2/redis/stats/"));
    assert.equal(opts.redirect, "error");
    return Response.json({
      total_monthly_requests: 1200,
      total_monthly_bandwidth: 50000,
    });
  });
  assert.deepEqual(await providerStats(), { commands: 1200, traffic: 50000 });
});
const id = "a".repeat(32),
  portal = "laia:portal:v1:" + id + ":",
  forms = "laia:member-form:v1:" + id + ":";
const file = randomUUID(),
  orphan = randomUUID(),
  trial = portal + "trial:" + "b".repeat(64) + ":";
const base = {
  rev: 1,
  users: { root: { change: {} } },
  tasks: [{ files: [{ id: file }] }],
  meetings: [],
  sessions: { test: { expires: at + 1 } },
  attempts: { secret: {} },
  audit: [{ text: "teste" }],
};
function fixture() {
  return new Map([
    [portal + "state", JSON.stringify(base)],
    [portal + file, "arquivo"],
    [portal + orphan, "preservado"],
    [forms + id, "{}"],
    [forms + id + ":lock", "ativo"],
    [trial + "state", JSON.stringify(base)],
    ["outro:state", "privado"],
  ]);
}
function database(map) {
  return {
    portal,
    forms,
    run: async ([cmd, ...args]) => {
      if (cmd === "GET") return map.get(args[0]);
      if (cmd === "SCAN")
        return [
          0,
          [...map.keys()].filter((x) => x.startsWith(args[2].slice(0, -1))),
        ];
      if (cmd === "MGET") return args.map((k) => map.get(k));
      throw Error("Comando inesperado");
    },
  };
}
test("cópia inclui anexos e formulários, exclui sessões e simulações, detecta órfãos sem apagar", async () => {
  const map = fixture();
  const { archive, orphans } = await inventory(database(map), at, 500000);
  assert.equal(orphans, 1);
  assert.equal(archive.entries.length, 4);
  assert.equal(map.get(portal + orphan), "preservado");
  const state = JSON.parse(archive.entries[0][1]);
  assert.deepEqual(state.sessions, {});
  assert.deepEqual(state.attempts, {});
  assert.deepEqual(state.audit, base.audit);
  const key = randomBytes(32).toString("hex");
  const data = encryptArchive(archive, key);
  assert.ok(!data.includes(Buffer.from("preservado")));
  assert.deepEqual(decryptArchive(data, key), archive);
  assert.throws(() => decryptArchive(data, key + "x"));
  data[data.length - 1] ^= 1;
  assert.throws(() => decryptArchive(data, key));
  assert.throws(() =>
    validate({
      ...archive,
      entries: [...archive.entries, ["outro:state", "foo"]],
    }),
  );
  map.delete(portal + file);
  await assert.rejects(inventory(database(map), at, 500000));
  await assert.rejects(recover(archive, async () => 1));
  const restored = new Map();
  await recover(archive, async ([cmd, k, v, flag]) => {
    if (cmd === "DBSIZE") return restored.size;
    if (cmd === "SET") {
      assert.equal(flag, "NX");
      restored.set(k, v);
      return "OK";
    }
    return restored.get(k);
  });
  assert.equal([...restored.keys()].at(-1), portal + "state");
  assert.deepEqual(restored, new Map(archive.entries));
});
test("limpeza limitada a simulações inativas e com revisão inalterada", async () => {
  const map = fixture(),
    db = database(map);
  const keys = [...map.keys(), trial + file];
  const run = db.run;
  let writes = 0;
  db.run = async (args) => {
    if (args[0] !== "EVAL") return run(args);
    writes++;
    assert.equal(args[2], 2);
    assert.equal(args[3], trial + "state");
    assert.equal(args[4], trial + file);
    assert.match(args[1], /s.rev~=/);
    assert.match(args[1], /session.expires/);
    return writes === 2 ? 2 : 0;
  };
  await cleanupTrials(db, keys, at);
  assert.equal(writes, 0);
  map.set(
    trial + "state",
    JSON.stringify({ ...base, sessions: {}, trialWrite: at - 13 * day }),
  );
  await cleanupTrials(db, keys, at);
  assert.equal(writes, 0);
  assert.equal((await cleanupTrials(db, keys, at + 2 * day)).count, 0);
  assert.equal(writes, 1);

  assert.equal((await cleanupTrials(db, keys, at + 2 * day)).count, 1);
  assert.equal(map.get(portal + file), "arquivo");
});
test("redução progressiva de consultas, sem atualizações secundárias no modo essencial", async (t) => {
  const { poll, observe, setMode } = await import("../components/polling.ts");
  const before = globalThis.document;
  globalThis.document = { hidden: false };
  t.after(() => {
    if (before) globalThis.document = before;
    else delete globalThis.document;
    setMode(0);
  });
  let delay,
    fn,
    calls = 0;
  t.mock.method(globalThis, "setTimeout", (f, n) => {
    delay = n;
    fn = f;
    return 123;
  });
  t.mock.method(globalThis, "clearTimeout", () => {});
  for (const [mode, ms] of [
    [0, 30000],
    [60, 30000],
    [75, 120000],
    [85, 300000],
    [95, 900000],
  ]) {
    observe(new Response(null, { headers: { "X-Laia-Mode": String(mode) } }));
    const stop = poll(() => calls++, 30000, true);
    assert.equal(delay, ms);
    fn();
    stop();
  }
  assert.equal(calls, 4);
  globalThis.document.hidden = true;
  const stop = poll(() => calls++, 30000);
  fn();
  stop();
  assert.equal(calls, 4);
});
test("inventário rejeita revisões concorrentes e orçamento insuficiente", async () => {
  const db = database(fixture());
  await assert.rejects(inventory(db, at, 10));
  const run = db.run;
  let gets = 0;
  db.run = async (args) =>
    args[0] === "GET" && args[1] === portal + "state" && ++gets === 2
      ? JSON.stringify({ ...base, rev: 2 })
      : run(args);
  await assert.rejects(inventory(db, at, 500000), /alterada/);
});
