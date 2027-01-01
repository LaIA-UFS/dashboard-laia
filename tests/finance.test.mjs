import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readState, transact } from "../lib/portal/store.ts";
import {
  runFinance,
  confirmPayment,
  reference,
  period,
  outstanding,
  position,
  active,
} from "../lib/portal/finance.ts";
import {
  months,
  title,
  marker,
  template,
  restyle,
  paid,
  due,
} from "../lib/portal/finance-sheet.ts";
import { apiPolicy } from "../lib/auth/api-policy.ts";
import { verifyOrigin } from "../lib/portal/request.ts";

for (const k of Object.keys(process.env))
  if (/^(UPSTASH|KV_|VERCEL|NOTION_)/.test(k)) delete process.env[k];
process.env.LAIA_DB_PATH = ":memory:";
process.env.FINANCE_PIX = randomUUID();
process.env.SESSION_SECRET = randomUUID();

test("finance: regras, separação por ano e horário de Maceió", () => {
  assert.equal(period(new Date("2027-01-01T02:59:59Z")), "2026-12");
  assert.equal(period(new Date("2027-01-01T03:00:00Z")), "2027-01");
  assert.equal(apiPolicy("GET", "/api/financeiro"), "session");
  assert.equal(apiPolicy("GET", "/api/financeiro/confirmar"), "deny");
  assert.equal(apiPolicy("GET", "/api/financeiro/sincronizar"), "cron");
  assert.equal(apiPolicy("GET", "/api/financeiro/repetir"), "cron");
  assert.throws(() =>
    verifyOrigin(
      new Request("https://example.org/api/financeiro/confirmar", {
        headers: { origin: "https://example.net" },
      }),
    ),
  );
  for (const v of [
    { id: "root" },
    { local: true },
    { trial: true },
    { detached: true },
    { status: "SUSPENDED" },
  ])
    assert.equal(active({ id: "fixture", status: "ACTIVE", ...v }), false);
  const requests = template(2028, false);
  assert.equal(requests.filter((r) => r.addChart).length, 2);
  assert.equal(requests.filter((r) => r.addSheet).length, 2);
  assert.equal(requests.filter((r) => r.addConditionalFormatRule).length, 2);
  assert.ok(requests.some((r) => r.setDataValidation?.rule.strict));
  assert.ok(!JSON.stringify(requests).includes("Pagamentos 2027"));
});

test("finance: fluxo anual, recusa de terceiros, baixa manual e reexecução", async () => {
  await transact((s) => {
    for (const id of ["a", "b", "c"])
      s.users[id] = {
        ...s.users.root,
        id,
        role: "MEMBER",
        name: "Teste " + id,
        contact: id + "@example.invalid",
        pending: id === "b",
        detached: id === "c",
      };
  });
  const rows = [[null, null, marker(2027)], [], [], ["ID", "Nome", ...months]];
  const api = {
    tabs: async () => [{ sheetId: 0, title: title(2027) }],
    rows: async (name) =>
      name.startsWith("Análises") ? summaryFixture(4) : structuredClone(rows),
    write: async (changes) => {
      for (const {
        updateCells: { start, rows: payload },
      } of changes) {
        const i = start.rowIndex;
        rows[i] ??= [];
        payload[0].values.forEach((v, j) => {
          if (v.userEnteredValue?.stringValue)
            rows[i][start.columnIndex + j] = v.userEnteredValue.stringValue;
        });
      }
    },
  };
  const messages = [];
  let reject = true;
  const send = async (...m) => {
    if (reject && m[0].startsWith("b")) throw Error("offline");
    messages.push(m);
  };
  const sync = async (date) =>
    runFinance(
      await readState(),
      new Date(date + "T12:00:00Z"),
      send,
      async () => api,
    );
  await sync("2026-12-28");
  assert.equal(messages.length, 0);
  assert.equal(rows.length, 6);
  assert.equal(rows[4][2], undefined);
  assert.equal((await sync("2027-01-01")).failed, 1);
  reject = false;
  await sync("2027-01-01");
  await sync("2027-01-02");
  assert.equal(messages.length, 2);
  assert.ok(messages[0][2].includes(process.env.FINANCE_PIX));
  assert.ok(messages[0][2].includes("R$ 3,50"));
  const s = await readState(),
    a = s.users.a,
    b = s.users.b;
  const ref = messages[0][4].split("#")[1];
  assert.equal(ref, reference(a, "2027-01"));
  await assert.rejects(confirmPayment(ref, "b", async () => api));
  await assert.rejects(
    confirmPayment(ref.replace("01.", "02."), "a", async () => api),
  );
  await assert.rejects(
    confirmPayment(ref, "a", async () => {
      throw Error("sharing");
    }),
  );
  assert.equal(rows[4][2], due);
  assert.equal(await confirmPayment(ref, "a", async () => api), true);
  assert.equal(rows[4][2], paid);
  assert.equal(rows[5][2], due);
  rows[4][2] = due;
  assert.equal(await confirmPayment(ref, "a", async () => api), false);
  assert.equal(rows[4][2], due);
  rows[5][2] = paid;
  await sync("2027-02-01");
  assert.equal(rows[5][2], paid);
  assert.equal(rows[5][3], due);
  assert.equal(messages.length, 4);
  const old = rows[4][1];
  rows[4][1] = "outro";
  assert.throws(() => position(rows, a));
  rows[4][1] = old;
  const state = await readState();
  assert.deepEqual(await outstanding(state, a, async () => api, "2027-02"), [
    "2027-01",
    "2027-02",
  ]);
  assert.deepEqual(
    await outstanding(
      state,
      { ...b, pending: false },
      async () => api,
      "2027-02",
    ),
    ["2027-02"],
  );
  await assert.rejects(outstanding(state, b, async () => api, "2027-02"));
  rows[4][2] = paid;
  rows[4][3] = paid;
  assert.deepEqual(await outstanding(state, a, async () => api, "2027-02"), []);
});

test("visual financeiro: descongela as duas abas sem alterar pagamentos, fórmulas ou proteções", () => {
  const created = template(2028, false);
  const tabs = created
    .filter((x) => x.addSheet)
    .map((x) => x.addSheet.properties);
  for (const t of tabs) {
    assert.equal(t.gridProperties.frozenRowCount, 0);
    assert.equal(t.gridProperties.frozenColumnCount, 0);
  }
  const changes = restyle(2027, [
    {
      properties: { title: title(2027) },
      bandedRanges: [
        {
          bandedRangeId: 12,
          range: { startRowIndex: 4, startColumnIndex: 1, endColumnIndex: 14 },
        },
      ],
      conditionalFormats: created
        .filter((x) => x.addConditionalFormatRule)
        .map((x) => x.addConditionalFormatRule.rule),
    },
    {
      properties: { sheetId: 20271, title: "Análises 2027" },
      charts: created
        .filter((x) => x.addChart)
        .map((x, i) => ({ chartId: i + 1, spec: x.addChart.chart.spec })),
    },
  ]);
  assert.equal(changes.filter((x) => x.updateSheetProperties).length, 2);
  assert.equal(changes.filter((x) => x.updateChartSpec).length, 2);
  assert.equal(changes.filter((x) => x.updateBanding).length, 1);
  assert.equal(changes.filter((x) => x.updateConditionalFormatRule).length, 2);
  for (const change of changes) {
    assert.ok(
      [
        "updateSheetProperties",
        "updateDimensionProperties",
        "repeatCell",
        "updateBanding",
        "updateChartSpec",
        "updateConditionalFormatRule",
      ].includes(Object.keys(change)[0]),
    );
    if (change.repeatCell)
      assert.doesNotMatch(
        change.repeatCell.fields,
        /userEnteredValue|numberFormat|dataValidation/,
      );
  }
  assert.throws(() => restyle(2027, []));
});

test("finance: falhas isoladas, baixa concorrente, resposta perdida e concorrência", async () => {
  const { DeliveryUnknown } = await import("../lib/portal/mail.ts");
  const { financeAlert, financeReason } =
    await import("../lib/portal/finance.ts");
  await transact((s) => {
    for (const id of ["a", "b", "d", "e"])
      s.users[id] = {
        ...s.users.root,
        id,
        name: "Teste " + id,
        role: "MEMBER",
        contact: id + "@example.invalid",
      };
  });
  const rows = [[null, null, marker(2027)], [], [], ["ID", "Nome", ...months]];
  const api = {
    tabs: async () => [{ title: title(2027) }],
    rows: async (name) =>
      name.startsWith("Análises") ? summaryFixture(4) : structuredClone(rows),
    write: async (changes) => {
      for (const {
        updateCells: { start, rows: payload },
      } of changes) {
        const r = (rows[start.rowIndex] ??= []);
        payload[0].values.forEach((v, j) => {
          if (v.userEnteredValue?.stringValue)
            r[start.columnIndex + j] = v.userEnteredValue.stringValue;
        });
      }
      if (rows[6]?.[4] === due) rows[6][4] = paid;
    },
  };
  const attempts = [];
  const sync = async (date) =>
    runFinance(
      await readState(),
      new Date(date + "T12:00:00Z"),
      async (to) => {
        attempts.push(to[0]);
        if (to.startsWith("e")) throw new DeliveryUnknown();
      },
      async () => api,
    );
  await sync("2026-12-10");
  rows[4][1] = "  TÉSTE   A ";
  rows[5][1] = "Outra pessoa";
  const both = await Promise.all([sync("2027-03-01"), sync("2027-03-01")]);
  assert.ok(both.some((r) => r.blocked === 1));
  assert.deepEqual(attempts.sort(), ["a", "e"]);
  assert.equal(rows[6][4], paid);
  rows[5][1] = "Teste b";
  await transact((s) => {
    for (const entry of Object.values(s.finance.periods["2027-03"]))
      if (entry.claimed) entry.claimed = 1;
  });
  assert.equal((await sync("2027-03-02")).failed, 1);
  assert.deepEqual(attempts, ["a", "e", "b"]);
  assert.equal(financeReason(Error("private value")), "unavailable");
  await financeAlert("2027-03", "header");
  await financeAlert("2027-03", "header");
  const notices = (await readState()).notices.filter(
    (n) => n.key === "finance/2027-03/header",
  );
  assert.deepEqual(
    notices.map((n) => n.user),
    ["root"],
  );
});

function summaryFixture(start) {
  return [
    ...Array.from({ length: start }, () => []),
    ...[...months, "ANO · 2027"].map((m) => [m, ...Array(8).fill(0)]),
  ];
}
test("finance: planilha compacta, baixa na primeira linha, meses invertidos e novo integrante", async () => {
  const { prepare, firstMember } = await import("../lib/portal/finance.ts");
  const { createHash } = await import("node:crypto");
  const id = (u) =>
    createHash("sha256")
      .update("finance-v1:" + u.id)
      .digest("hex");
  const state = await readState();
  const { a, b, d, e } = state.users;
  const rows = [
    ["", marker(2027)],
    ["ID", "Integrante", ...months],
    ...[a, b, d].map((u) => [id(u), "    " + u.name]),
  ];
  rows[3][6] = paid;
  const api = {
    tabs: async () => [{ sheetId: 0, title: title(2027) }],
    rows: async (name) =>
      name.startsWith("Análises") ? summaryFixture(2) : structuredClone(rows),
    write: async (changes) => {
      for (const { insertDimension, updateCells } of changes) {
        if (insertDimension) {
          const { startIndex, endIndex } = insertDimension.range;
          rows.splice(
            startIndex,
            0,
            ...Array.from({ length: endIndex - startIndex }, () => []),
          );
          continue;
        }
        const { start, rows: payload } = updateCells;
        payload.forEach((r, k) =>
          r.values.forEach((v, j) => {
            if (v.userEnteredValue?.stringValue)
              rows[start.rowIndex + k][start.columnIndex + j] =
                v.userEnteredValue.stringValue;
          }),
        );
      }
    },
  };
  const messages = [];
  const sync = () =>
    runFinance(
      state,
      new Date("2027-05-01T12:00:00Z"),
      async (...m) => messages.push(m),
      async () => api,
    );
  assert.equal((await sync()).sent, 3);
  assert.equal(rows[3][6], paid);
  assert.equal(position(rows, d), 5);
  assert.equal(position(rows, e), 4);
  assert.equal(firstMember(rows), 2);
  assert.equal(
    await confirmPayment(reference(a, "2027-05"), "a", async () => api),
    true,
  );
  assert.equal(rows[2][6], paid);
  assert.equal((await sync()).sent, 0);
  assert.equal(messages.length, 3);
  [rows[1][2], rows[1][3]] = [rows[1][3], rows[1][2]];
  await assert.rejects(prepare(api, 2027, [a], 2), /header/);
  assert.equal(rows[2][3], undefined);
});
