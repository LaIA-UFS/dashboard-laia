import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  consolidate,
  applySample,
  eligible,
} from "../lib/portal/attendance.ts";
import { stats } from "../lib/portal/model.ts";
import { projectView } from "../lib/portal/access.ts";
import { transact, readState } from "../lib/portal/store.ts";
import { mutate } from "../lib/portal/actions.ts";
for (const k of Object.keys(process.env))
  if (/^(KV_|UPSTASH_|VERCEL)/.test(k)) delete process.env[k];
process.env.LAIA_DB_PATH = ":memory:";
test("Sessões simultâneas, atrasos, saídas e limites", () => {
  assert.deepEqual(
    consolidate(
      [
        [70, 95],
        [10, 45],
        [20, 60],
        [70, 95],
      ],
      0,
      100,
    ),
    { first: 10, last: 95, duration: 75, percent: 75 },
  );
  assert.equal(
    consolidate(
      [
        [-10, 80],
        [50, 110],
      ],
      0,
      100,
    ).percent,
    100,
  );
  assert.throws(() => consolidate([[80, 10]], 0, 100));
  assert.throws(() => consolidate([], 1, 1));
  assert.equal(
    eligible({ status: "ACTIVE", since: "20/12/2026" }, "2026-12-18"),
    false,
  );
  assert.equal(eligible({ status: "SUSPENDED" }, "2026-12-18"), false);
});
test("Isolamento, conferência, reprocessamento e justificativa", async () => {
  const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
  await transact((s) => {
    for (const id of [a, b, c, "root"]) {
      if (id !== "root")
        s.users[id] = {
          ...s.users.root,
          id,
          role: "MEMBER",
          since: "01/01/2024",
          googleId: "users/" + id,
        };
      s.sessions[id] = { user: id, expires: Date.now() + 60000 };
    }
  });
  const meeting = {
    action: "meeting",
    title: "Teste",
    kind: "Seleção",
    team: "",
    description: "",
    notes: "",
    people: [a, b, c],
    date: "2025-01-01",
    time: "12:00",
    end: "2025-01-01T13:00",
  };
  await mutate("root", meeting);
  const start = Date.parse("2025-01-01T15:00Z"),
    end = start + 3600000,
    now = end + 86400000;
  const sample = {
    conference: "unit",
    start,
    end,
    participants: [
      {
        key: "a",
        user: "users/" + a,
        label: "Privado",
        intervals: [[start, start + 2700000]],
      },
      { key: "x", label: "Privado", intervals: [[start, start + 900000]] },
    ],
  };
  const id = await transact((s) => {
    const m = s.meetings[0];
    applySample(s, m, sample, now);
    assert.equal(m.records[a].status, "Presente");
    const n = s.notices.length;
    applySample(s, m, sample, now + 3600000);
    assert.equal(s.notices.length, n);
    assert.equal(m.records[b].status, "Pendente");
    m.matches = { x: c };
    delete m.stableSince;
    applySample(s, m, sample, now + 3600001);
    assert.equal(m.records[c].status, "Presença parcial");
    assert.equal(m.records[b].status, "Pendente");
    applySample(s, m, sample, now + 7200001);
    assert.equal(stats([m], b, false).absent, 1);
    assert.equal(stats([{ ...m, optional: true }], b, false).absent, 0);
    assert.equal(stats([{ ...m, cancelled: true }], b, false).absent, 0);
    const view = projectView(s, s.users[b], "individual");
    assert.deepEqual(Object.keys(view.meetings[0].records), [b]);
    assert.ok(!JSON.stringify(view).includes("Privado"));
    assert.throws(() => projectView(s, s.users[b], "frequencia"));
    return m.id;
  });
  await mutate(b, { action: "justify", id, description: "Motivo" });
  const review = {
    action: "review",
    person: b,
    id,
    decision: "Aprovada",
    feedback: "Aceita",
  };
  await assert.rejects(mutate(b, review));
  await mutate("root", review);
  await transact((s) => applySample(s, s.meetings[0], sample, now + 8000000));
  const result = stats((await readState()).meetings, b, false);
  assert.equal(result.absent, 0);
  assert.equal(result.excused, 1);
});
