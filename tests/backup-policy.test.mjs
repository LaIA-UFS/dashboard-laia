import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { privatePath } from "../scripts/private-path.mjs";

const backups = ["backup.laia", "tmp/archive.LAIA.1", "snapshot.rdb", "cache/arquivo.DpApi", "db2/arquivo.rdb.gz", "user.rdb.dpapi", "tmp/file.DPAPI.old"];
const scanner = resolve("scripts/check-security.mjs");

test("cópias Redis e DPAPI ficam fora do Git e do envio à Vercel", () => {
  for (const name of backups) {
    assert.ok(privatePath(name));
    assert.ok(privatePath(name.replaceAll("/", "\\")));
  }
  assert.equal(privatePath("tests/backup-policy.test.mjs"), false);
  for (const file of [".gitignore", ".vercelignore"]) {
    // O empacotamento remoto pode omitir os próprios arquivos de exclusão.
    if (!existsSync(file) && !existsSync(".git")) continue;
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    for (const rule of ["*.laia", "*.laia.*", "*.rdb", "*.dpapi", "*.rdb.*", "*.dpapi.*"])
      assert.ok(lines.includes(rule));
  }
});

test("a verificação de origem bloqueia até uma cópia binária na raiz sem registrar seu nome", t => {
  const cwd = mkdtempSync(join(tmpdir(), "laia-policy-"));
  t.after(() => rmSync(cwd, {recursive:true, force:true}));
  const run = () => spawnSync(process.execPath, [scanner, "--source"], {cwd, encoding:"utf8"});
  assert.equal(run().status, 0);
  writeFileSync(join(cwd, "snapshot.rdb"), Buffer.alloc(16));
  const blocked = run();
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /Caminho sensível bloqueado/);
  assert.doesNotMatch(blocked.stderr + blocked.stdout, /snapshot/);
});

test("o índice rejeita inclusão forçada de backup em repositório descartável", {
  skip: !existsSync(".git") && spawnSync("git", ["--version"]).error?.code === "ENOENT",
}, t => {
  const cwd = mkdtempSync(join(tmpdir(), "laia-index-"));
  t.after(() => rmSync(cwd, {recursive:true, force:true}));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const run = (bin, ...args) => spawnSync(bin, args, {cwd, env, encoding:"utf8"});
  const git = (...args) => run("git", ...args);
  assert.equal(git("init", "--quiet").status, 0);
  assert.equal(git("config", "user.name", "Teste").status, 0);
  assert.equal(git("config", "user.email", "test@example.invalid").status, 0);
  const scan = () => run(process.execPath, scanner, "--staged");
  assert.equal(scan().status, 0);
  writeFileSync(join(cwd, "synthetic.dpapi"), Buffer.alloc(8));
  assert.equal(git("add", "-f", "synthetic.dpapi").status, 0);
  const result = scan();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Caminho sensível bloqueado/);
  assert.doesNotMatch(result.stderr + result.stdout, /synthetic/);
});
