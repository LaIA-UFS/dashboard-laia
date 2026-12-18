import test from "node:test";
import assert from "node:assert/strict";
import { matrix, sheetRequests, safePermissions } from "../lib/portal/sheet.ts";
const owner = {
  type: "user",
  role: "owner",
  emailAddress: "laia@dcomp.ufs.br",
};
const reader = {
  type: "user",
  role: "writer",
  emailAddress: "editor@example.invalid",
};
test("Compartilhamento bloqueia estranhos, grupos, links e dados incompletos", () => {
  const check = (permissions) =>
    safePermissions(
      { permissions, mimeType: "application/vnd.google-apps.spreadsheet" },
      [reader.emailAddress],
    );
  assert.ok(check([owner, reader]));
  for (const p of [
    undefined,
    [],
    [reader],
    [owner, { type: "anyone" }],
    [owner, { type: "domain" }],
    [owner, { ...reader, type: "group" }],
    [owner, { ...reader, emailAddress: "outro@example.invalid" }],
  ])
    assert.equal(check(p), false);
});
test("Uma linha por reunião, sem fórmulas, justificativas ou dados de contato", () => {
  const person = {
    name: "Nome",
    status: "ACTIVE",
    email: "privado",
    googleId: "privado",
  };
  const users = {
    a: { ...person, id: "a" },
    b: { ...person, id: "b" },
    root: { ...person, id: "root" },
  };
  const item = {
    id: "r1",
    date: "2026-01-01",
    time: "09:00",
    title: "=1+1",
    kind: "Geral",
    link: "privado",
    records: { a: { status: "Presente", request: { description: "privado" } } },
  };
  const next = { ...item, id: "r2", date: "2026-02-01", cancelled: true };
  const rows = matrix({ users, meetings: [next, item] });
  assert.deepEqual(rows, matrix({ users, meetings: [item, next] }));
  assert.equal(rows.length, 3);
  assert.equal(rows[0].values.length, 7);
  assert.notEqual(rows[0].values[5].note, rows[0].values[6].note);
  assert.deepEqual(rows[1].values[0].userEnteredValue, { stringValue: "=1+1" });
  assert.deepEqual(
    rows[1].values.slice(5).map((c) => c.userEnteredValue.stringValue),
    ["Presente", "Não convocado"],
  );
  assert.equal(rows[2].values[5].userEnteredValue.stringValue, "Cancelada");
  assert.ok(!JSON.stringify(rows).includes("privado"));
  const ops = sheetRequests(rows, []);
  const properties = ops[0].addSheet.properties;
  const lock = ops[1].addProtectedRange.protectedRange;
  assert.throws(() => sheetRequests(rows, [{ properties }]));
  assert.throws(() =>
    sheetRequests(rows, [
      { properties, protectedRanges: [{ ...lock, warningOnly: true }] },
    ]),
  );
  const updates = sheetRequests(rows, [
    { properties, protectedRanges: [lock] },
  ]);
  assert.ok(!updates.some((op) => op.addSheet));
  assert.deepEqual(updates[1].updateCells.rows, rows);
});
