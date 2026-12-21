import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { sealData } from "iron-session";
import { ADMIN_EMAIL, credentialVersion } from "../lib/auth/credentials.ts";
import { apiPolicy, validEnvelope } from "../lib/auth/api-policy.ts";
import { purgeExpired } from "../lib/portal/retention.ts";
import { readState } from "../lib/portal/store.ts";

test("toda rota tem política e novas rotas ficam fechadas por padrão", () => {
  const routes = readdirSync("app/api", {recursive:true})
    .filter(path => path.endsWith("route.ts"));
  assert.ok(routes.length >= 13);
  for (const file of routes) {
    const path = "/api/" + file.replaceAll("\\","/").replace(/\/route\.ts$/, "");
    const content = readFileSync("app/api/" + file, "utf8");
    const methods = Array.from(content.matchAll(/export (?:async function |\{ )(GET|POST|DELETE|PUT|PATCH|OPTIONS)\b/g), m=>m[1]);
    assert.ok(methods.length, path);
    for (const method of methods) assert.notEqual(apiPolicy(method,path),"deny",path);
  }
  assert.equal(apiPolicy("GET","/api/meet"),"oauth");
  assert.equal(apiPolicy("POST","/api/meet"),"session");
  assert.equal(apiPolicy("POST","/api/meet/minutes"),"session");
  assert.equal(apiPolicy("POST","/api/meet/collect"),"queue");
  assert.equal(apiPolicy("GET","/api/entregas/retry"),"cron");
  assert.equal(apiPolicy("GET","/api/conta"),"deny");
  assert.equal(apiPolicy("GET","/api/nova"),"deny");
  assert.equal(apiPolicy("DELETE","/api/portal"),"deny");
});

test("a sessão precisa estar íntegra, dentro da validade e na versão atual", async () => {
  const password = randomBytes(32).toString("hex");
  process.env.SESSION_SECRET = password;
  process.env.ADMIN_PASSWORD_HASH = randomBytes(16).toString("hex");
  const value = { sid:"local", email:ADMIN_EMAIL, expiresAt:Date.now()+60000,
    version:credentialVersion(process.env.ADMIN_PASSWORD_HASH) };
  const seal = data => sealData(data,{password,ttl:28800});
  const cookie = await seal(value);
  assert.equal(await validEnvelope(cookie),true);
  assert.equal(await validEnvelope(),false);
  assert.equal(await validEnvelope("inválido"),false);
  assert.equal(await validEnvelope(await seal({...value,expiresAt:1})),false);
  assert.equal(await validEnvelope(await seal({...value,version:"antiga"})),false);
});

test("prévia não chega ao armazenamento institucional", async () => {
  process.env.VERCEL_ENV="preview";
  await assert.rejects(readState(),/prévia/);
});

test("limpeza diária preserva a auditoria, pendências válidas e o controle de avisos", () => {
  const now=10*86400000;
  const s = {
    sessions:{old:{user:"x",expires:now},valid:{user:"x",expires:now+1}},
    users:{x:{status:"ACTIVE",change:{until:now}}},
    attempts:{old:{expires:now}}, requests:{old:0},
    subscriptions:[{sid:"valid",user:"x"},{sid:"old",user:"x"}],
    claims:[{user:"x",expires:now},{user:"x",expires:now+1}],
    jobs:[{status:"sent",next:1},{status:"sent",next:1,absenceWarning:true,attendanceMail:"texto",endpoint:"url"},
      {status:"pending",next:0,attendanceMail:"pendente"}],
    meetings:[{id:"item"}], audit:[{at:"data"}], tasks:[{id:"atividade"}],
  };
  const original=structuredClone(s);
  purgeExpired(s,now);
  assert.deepEqual(Object.keys(s.sessions),["valid"]);
  assert.equal(s.users.x.change,undefined);
  assert.equal(s.subscriptions.length,1);
  assert.equal(s.claims.length,1);
  assert.deepEqual(s.jobs,[{status:"sent",next:1,absenceWarning:true},original.jobs[2]]);
  assert.deepEqual(s.attempts,{});
  assert.deepEqual(s.requests,{});
  for (const key of ["meetings","audit","tasks"]) assert.deepEqual(s[key],original[key]);
  const clean=structuredClone(s);
  purgeExpired(s,now);
  assert.deepEqual(s,clean);
});
