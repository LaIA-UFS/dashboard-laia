import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { authenticate, current, revoke } from "../lib/portal/accounts.ts";
import { hashPassword } from "../lib/auth/credentials.ts";
import { readState, transact } from "../lib/portal/store.ts";
for (const k of Object.keys(process.env))
  if (/^(UPSTASH|KV_|VERCEL|MFA_KEY)/.test(k)) delete process.env[k];
process.env.LAIA_DB_PATH = ":memory:";
const random = () => randomBytes(32).toString("hex");
process.env.SESSION_SECRET = random();
process.env.ADMIN_PASSWORD_HASH = await hashPassword(random());
for (const role of ["MEMBER", "DIRECTOR", "EXECUTIVE"]) {
  test(
    role +
      " entra só com senha depois da aprovação e perde acesso com a suspensão",
    async () => {
      const id = randomUUID(),
        email = id + "@example.invalid",
        password = random(),
        hash = await hashPassword(password);
      await transact((s) => {
        s.users[id] = { ...s.users.root, id, email, role, hash, pending: true };
        (s.factors ??= {})[id] = { sealed: "legacy" };
      });
      const login = () => authenticate(email, password, id);
      assert.equal(await login(), null);
      await transact((s) => {
        s.users[id].pending = false;
      });
      assert.equal(await authenticate(email, random(), id), null);
      const first = await login(),
        second = await login();
      assert.ok(first.sid);
      assert.notEqual(first.sid, second.sid);
      assert.equal(current(await readState(), second.sid).role, role);
      assert.equal(second.step, undefined);
      await transact((s) => {
        s.users[id].status = "SUSPENDED";
        revoke(s, id);
      });
      assert.equal(await login(), null);
      const last = await readState();
      assert.throws(() => current(last, first.sid));
      assert.throws(() => current(last, second.sid));
    },
  );
}
