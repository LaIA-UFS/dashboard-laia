import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { TOTP } from "otpauth";
import { ADMIN_EMAIL, hashPassword } from "../lib/auth/credentials.ts";
import {
  authenticate,
  completeLogin,
  current,
  revoke,
} from "../lib/portal/accounts.ts";
import { readState, transact } from "../lib/portal/store.ts";
import { beginFactor, advanceFactor } from "../lib/auth/factor.ts";
for (const k of Object.keys(process.env))
  if (/^(KV_|UPSTASH_|VERCEL)/.test(k)) delete process.env[k];
process.env.LAIA_DB_PATH = ":memory:";
const random = () => randomBytes(32).toString("hex");
process.env.SESSION_SECRET = random();
process.env.MFA_KEY = random();
const pw = random();
process.env.ADMIN_PASSWORD_HASH = await hashPassword(pw);
const login = () => authenticate(ADMIN_EMAIL, pw, "fixture");

test("sessão privilegiada exige dois fatores e recuperação substitui o dispositivo", async () => {
  const first = await login();
  assert.equal(first.step, "mail");
  assert.equal(first.delivery.to, ADMIN_EMAIL);
  const initial = await readState();
  assert.deepEqual(initial.sessions, {});
  assert.ok(!JSON.stringify(initial).includes(first.delivery.code));
  assert.ok(!JSON.stringify(initial).includes(first.token));
  initial.sessions.old = { user: "root", expires: Date.now() + 60000 };
  assert.throws(() => current(initial, "old"));
  assert.equal(await completeLogin(first.token, "00000000"), null);
  const setup = await completeLogin(first.token, first.delivery.code);
  assert.equal(setup.step, "setup");
  assert.equal(await completeLogin(first.token, first.delivery.code), null);
  const device = new TOTP({ secret: setup.secret });
  const code = device.generate();
  const results = await Promise.all([
    completeLogin(setup.token, code),
    completeLogin(setup.token, code),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  const { sid } = results.find(Boolean);
  const state = await readState();
  assert.equal(current(state, sid).role, "EXECUTIVE");
  assert.ok(!JSON.stringify(state).includes(setup.secret));
  assert.ok(!JSON.stringify(state).includes(setup.recovery));
  const again = await login();
  assert.equal(again.step, "otp");
  assert.equal(again.delivery, undefined);
  assert.equal(await completeLogin(again.token, code), null);
  const next = device.generate({
    timestamp: (state.factors.root.counter + 1) * 30000,
  });
  const verified = await completeLogin(again.token, next);
  assert.ok(verified.sid);
  const replace = await login();
  const reset = await completeLogin(replace.token, setup.recovery);
  assert.equal(reset.step, "setup");
  const newCode = new TOTP({ secret: reset.secret }).generate();
  const recovered = await completeLogin(reset.token, newCode);
  assert.ok(recovered.sid);
  const after = await readState();
  assert.throws(() => current(after, sid));
  assert.throws(() => current(after, verified.sid));
  const last = await login();
  assert.equal(await completeLogin(last.token, setup.recovery), null);
  await transact((s) => revoke(s, "root"));
  assert.equal(await completeLogin(last.token, reset.recovery), null);
});
test("códigos expiram, bloqueiam após cinco erros e respeitam suspensão e troca de senha", async () => {
  const base = await readState();
  delete base.factors;
  const start = beginFactor(base, base.users.root);
  for (const change of [
    (s) => (s.users.root.status = "SUSPENDED"),
    (s) => (s.users.root.hash = random()),
    (s) => (s.challenges.root.until = Date.now() - 1),
    (s) => (s.users.root.detached = true),
  ]) {
    const copy = structuredClone(base);
    change(copy);
    assert.equal(advanceFactor(copy, start.token, start.delivery.code), null);
  }
  for (let i = 0; i < 5; i++)
    assert.equal(advanceFactor(base, start.token, "00000000"), null);
  assert.equal(advanceFactor(base, start.token, start.delivery.code), null);
});
