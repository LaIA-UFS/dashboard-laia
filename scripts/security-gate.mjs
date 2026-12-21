import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

// Never make production credentials available to tests, npm audit or their subprocesses.
const env = { ...Object.fromEntries(["PATH","HOME","TEMP","TMP","TMPDIR","SystemRoot","USERPROFILE"]
  .filter(key => process.env[key]).map(key => [key,process.env[key]])),
  LAIA_DB_PATH: ":memory:", CI: "true" };
const tests = readdirSync("tests").filter(name => name.endsWith(".test.mjs")).map(name => "tests/" + name);
if (!tests.length) throw Error("Testes ausentes");
const suite = spawnSync(process.execPath, ["--experimental-strip-types","--test", ...tests], {
  env, stdio: "ignore", timeout: 180000,
});
if (suite.status !== 0) throw Error("Testes falharam. Reproduza localmente com npm run test:security.");
console.log("Testes de segurança e regressão concluídos.");
if (process.env.VERCEL_ENV === "production") {
  const audit = spawnSync("npm", ["audit","--audit-level=moderate","--registry=https://registry.npmjs.org"],
    { env, stdio: "ignore", timeout: 60000 });
  if (audit.status !== 0) throw Error("Auditoria de dependências reprovada ou indisponível.");
}
