import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { NextRequest } from "next/server.js";
import { hashPassword } from "../lib/auth/credentials.ts";
import { authenticate, current } from "../lib/portal/accounts.ts";
import { readState, transact } from "../lib/portal/store.ts";

for (const key of Object.keys(process.env))
  if (/^(UPSTASH|KV_|VERCEL|GOOGLE_|NOTION_|MFA_KEY)/.test(key)) delete process.env[key];
const random = () => randomBytes(32).toString("hex");
const origin = "https://portal.example.invalid";
Object.assign(process.env, {
  APP_URL: origin, LAIA_DB_PATH: ":memory:", SESSION_SECRET: random(),
  ADMIN_PASSWORD_HASH: await hashPassword(random()),
  GOOGLE_MEET_CLIENT_ID: random(), GOOGLE_MEET_CLIENT_SECRET: random(),
});

// O carregador só existe neste processo de teste. As rotas usam o banco
// em memória, a sessão real e adaptadores locais para Next, e-mail e fila.
const root = new URL("../", import.meta.url);
const fixture = new URL("./session-adapters.mjs", import.meta.url).href;
const adapters = await import(fixture);
const hooks = registerHooks({
  resolve(spec, context, next) {
    const parent = context.parentURL ?? "";
    const local = url => ({url, shortCircuit:true});
    if (parent.endsWith("/lib/auth/session.ts")) {
      if (["server-only", "next/headers", "next/navigation", "../portal/directory"].includes(spec))
        return local(fixture);
      if (spec.startsWith(".")) return local(new URL(spec + ".ts", parent).href);
    }
    if (parent.endsWith("/lib/portal/signup.ts") && spec === "./mail.ts") return local(fixture);
    if (parent.endsWith("/app/api/meet/route.ts")) {
      if (spec === "next/server") return next("next/server.js", context);
      if (["@/lib/portal/directory", "@/lib/portal/meet-queue"].includes(spec)) return local(fixture);
      if (spec.startsWith("@/")) return local(new URL(spec.slice(2) + ".ts", root).href);
    }
    return next(spec, context);
  },
});
const session = await import("../lib/auth/session.ts");
const signup = await import("../lib/portal/signup.ts");
const meet = await import("../app/api/meet/route.ts");
hooks.deregister();

async function member() {
  const id = randomUUID(), email = id + "@example.invalid", password = random();
  const hash = await hashPassword(password);
  await transact(s => {
    s.users[id] = {...s.users.root, name:"Pessoa Teste", id, email, role:"MEMBER", hash};
  });
  const login = await authenticate(email, password, id);
  assert.ok(login?.sid);
  await session.createAdminSession(login.sid, login.expires);
  return {id, email, password, sid:login.sid};
}

test("a sessão emitida pelo portal expira no logout e revoga apenas o dispositivo atual", async () => {
  const {id, email, password, sid} = await member();
  const other = await authenticate(email, password, id);
  const saved = adapters.jar.get(session.SESSION_COOKIE);
  assert.ok(saved.options.httpOnly && saved.options.secure);
  assert.equal(saved.options.sameSite, "strict");
  assert.equal(saved.options.path, "/");
  assert.ok(saved.options.maxAge > 0 && saved.options.maxAge <= 28800);
  assert.equal((await session.getSession()).user.id, id);
  await transact(s => { s.subscriptions = [{user:id, sid}, {user:id, sid:other.sid}]; });
  await session.destroyAdminSession();
  assert.equal(adapters.jar.has(session.SESSION_COOKIE), false);
  const state = await readState();
  assert.deepEqual(state.subscriptions.map(x => x.sid), [other.sid]);
  assert.equal(current(state, other.sid).id, id);
  adapters.jar.set(session.SESSION_COOKIE, saved);
  assert.equal(await session.getSession(), null);
  adapters.jar.clear();
});

test("recuperação por e-mail invalida links anteriores e sessões, com uso único", async t => {
  t.mock.method(globalThis, "fetch", async url => {
    assert.match(String(url), /^https:\/\/api\.pwnedpasswords\.com\/range\//);
    return new Response("A".repeat(35) + ":0");
  });
  const {id, email, password, sid} = await member();
  const jobs = [];
  const request = address => signup.publicRequest({action:"recover", email:address}, job => jobs.push(job));
  assert.equal(await request("unknown@example.invalid"), await request(email));
  await jobs.shift()();
  assert.equal(adapters.outbox.length, 0);
  await jobs.shift()();
  await request(email);
  await jobs.shift()();
  assert.equal(adapters.outbox.length, 2);
  const next = random() + "Z!";
  const reset = code => signup.accountRequest({action:"reset", code, password:next, repeat:next});
  const [old, valid] = adapters.outbox.splice(0).map(msg => {
    assert.equal(msg.to, email);
    return msg.path.split("#reset=")[1];
  });
  await assert.rejects(reset(old), /expirado/);
  assert.equal(current(await readState(), sid).id, id);
  await reset(valid);
  await assert.rejects(reset(valid), /expirado/);
  assert.equal(await session.getSession(), null);
  assert.equal(await authenticate(email, password, id), null);
  assert.ok((await authenticate(email, next, id)).sid);
});

for (const scenario of ["valid", "cancelled", "revoked"]) {
  test("retorno Google com provedor simulado: " + scenario, async t => {
    const {id} = await member();
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, options) => {
      calls.push(url);
      if (url === "https://oauth2.googleapis.com/token") {
        assert.ok(options.body.get("code_verifier"));
        return Response.json({access_token:random()});
      }
      assert.equal(url, "https://openidconnect.googleapis.com/v1/userinfo");
      return Response.json({sub:"901234", email:"linked@example.invalid", email_verified:true});
    });
    const endpoint = origin + "/api/meet";
    const start = await meet.POST(new NextRequest(endpoint, {method:"POST", headers:{origin}}));
    assert.equal(start.status, 200);
    const cookie = start.cookies.get("laia-meet-state");
    assert.ok(cookie.httpOnly && cookie.secure);
    assert.equal(cookie.path, "/api/meet");
    assert.equal(cookie.maxAge, 600);
    const state = (await start.text()).match(/state=([\w-]+)/)[1];
    if (scenario === "revoked") await session.destroyAdminSession();
    const query = new URLSearchParams({state});
    if (scenario !== "cancelled") query.set("code", random());
    const result = await meet.GET(new NextRequest(endpoint + "?" + query, {
      headers:{cookie:cookie.name + "=" + cookie.value},
    }));
    const ok = scenario === "valid";
    assert.match(await result.text(), ok ? /google=ok/ : /google=erro/);
    assert.equal(result.headers.get("cache-control"), "no-store");
    assert.equal(result.cookies.get(cookie.name).maxAge, 0);
    assert.equal(calls.length, ok ? 2 : 0);
    assert.equal((await readState()).users[id].googleId, ok ? "users/901234" : undefined);
  });
}
