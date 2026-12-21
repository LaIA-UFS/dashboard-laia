import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
if (!process.env.CI && !process.env.VERCEL && existsSync(".git")) {
  const git = (...args) => spawnSync("git", args, { encoding: "utf8" });
  const current = git("config", "--get", "core.hooksPath");
  if (current.status === 1 && !["pre-commit", "commit-msg", "pre-push"].some(name => existsSync(".git/hooks/" + name))) {
    if (git("config", "--local", "core.hooksPath", ".githooks").status !== 0)
      throw Error("Instalação das verificações locais falhou");
  } else if (current.stdout?.trim() !== ".githooks") {
    console.warn("Hooks locais preservados. Integre as verificações descritas em SECURITY.md.");
  }
}
