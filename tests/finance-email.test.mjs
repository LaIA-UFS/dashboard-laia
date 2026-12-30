import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { feeHtml, feeText, pixCode } from "../lib/portal/finance-email.ts";

test("Pix and payment confirmation are separate, HTML-safe actions", () => {
  const fee = { firstName: "<b>Teste</b>", month: "Janeiro de 2027", pix: randomUUID() };
  const base = "https://example.org";
  const path = "/contribuicao#2027-01." + "a".repeat(64);
  const html = feeHtml(fee, base, path);
  const links = Array.from(html.matchAll(/href="([^"]+)"/g), m => m[1]);
  assert.deepEqual(links, [base + "/contribuicao/pix/" + pixCode(fee.pix), base + path]);
  assert.ok(!links[0].includes(fee.pix));
  assert.ok(!html.includes(fee.firstName));
  assert.ok(!html.includes("<script"));
  for (const content of [html, feeText(fee, base)]) {
    for (const item of [fee.month, fee.pix, "R$ 3,50", links[0], "auditoria", "comprovante"])
      assert.ok(content.includes(item));
  }
  assert.throws(() => feeHtml(fee, base, "/other"));
  const preview = feeHtml(fee, base, "/contribuicao#previa");
  assert.ok(preview.includes("#previa") && !preview.includes(path));
});
