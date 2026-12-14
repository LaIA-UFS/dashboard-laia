import { hash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const git = (...args) =>
  execFileSync("git", args, { maxBuffer: 128 * 1024 * 1024 }).toString();
const indicators = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:gh[pousr]_[\w]{32,}|github_pat_[\w]{60,}|ntn_[\w-]{35,}|GOCSPX-[\w-]{20,}|1\/\/[\w-]{40,})\b/,
  /(?:MFA_KEY|SESSION_SECRET|NOTION_(?:FORM_)?TOKEN|UPSTASH_REDIS_REST_TOKEN|KV_REST_API_TOKEN|GOOGLE_(?:REFRESH_TOKEN|CLIENT_SECRET)|VAPID_PRIVATE_KEY|CRON_SECRET)[ \t]*[:=][ \t]*["']?[A-Za-z0-9+_/.-]{22,}/,
  /(?:redis|rediss|postgresql):\/\/[^/\s]+:[^/\s]+@/i,
];
import { privatePath } from "./private-path.mjs";
const badPath =
  /(?:^|\/)(?:\.env(?!\.example$)(?:\..*)?|\.npmrc|credentials.*\.json|client_secret.*\.json|.*\.(?:pem|key|p12|sqlite3?|sql|dump|bundle|bak))$|^public\/(?:.*\.(?:map|xlsx?|csv|pdf|zip|docx?))$/i;
let findings = 0,
  historicalFixtures = 0;
function check(data, scope, path) {
  if (data.subarray(0, 8192).includes(0)) return;
  const source = data.toString("utf8");
  for (const [index, pattern] of indicators.entries())
    for (const [match] of source.matchAll(
      new RegExp(pattern.source, pattern.flags + "g"),
    )) {
      // Only the reviewed historical fixtures, never an exemption for current files.
      if (
        path === "tests/forms.test.mjs" &&
        [
          "b90fdc84e3d573f2dd2ff4b5c4da62c97bd93b948a33ff7eacbc3a476640c956",
          "c72790b4cacd114e1860ec1ff4881e6bd326a3ee505faacc5a116899aee8feba",
          "9e8279f83c47f9c3a1ab4d7f3774eb7814e3767cfb9b0fe77b936d3bc7b6b577",
        ].includes(hash("sha256", match))
      ) {
        historicalFixtures++;
        continue;
      }
      findings++;
      console.error(scope, "assinatura", index + 1);
    }
}
const files = git(
  "ls-files",
  "-z",
  "--cached",
  "--others",
  "--exclude-standard",
)
  .split("\0")
  .filter(Boolean);
for (const file of files) {
  if (privatePath(file) || badPath.test(file)) {
    findings++;
    console.error("Caminho sensível na árvore atual");
  }
  if (existsSync(file)) check(readFileSync(file), "projeto");
}
const objects = git("rev-list", "--objects", "--all").trim().split("\n");
for (const line of objects)
  if (privatePath(line.slice(41)) || badPath.test(line.slice(41))) {
    findings++;
    console.error("Caminho sensível no histórico");
  }
const batch = execFileSync("git", ["cat-file", "--batch"], {
  input: objects.map((r) => r.split(" ")[0]).join("\n") + "\n",
  maxBuffer: 128 * 1024 * 1024,
});
let offset = 0,
  objectIndex = 0;
while (offset < batch.length) {
  const path = objects[objectIndex++].slice(41);
  const end = batch.indexOf(10, offset);
  const [, type, length] = batch.toString("ascii", offset, end).split(" ");
  if (!Number.isSafeInteger(Number(length)))
    throw Error("Leitura Git incompleta");
  offset = end + 1;
  if (type === "blob" || type === "commit")
    check(batch.subarray(offset, offset + Number(length)), "histórico", path);
  offset += Number(length) + 1;
}
let assets = 0;
for (const dir of ["public", ".next/static"]) {
  if (!existsSync(dir)) throw Error("Execute o build antes da verificação");
  for (const entry of readdirSync(dir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    assets++;
    if (privatePath(join(entry.parentPath, entry.name))) {
      findings++;
      console.error("Diretório privado entre os arquivos públicos");
    }
    if (entry.name.endsWith(".map")) {
      findings++;
      console.error("Source map público");
    }
    const data = readFileSync(join(entry.parentPath, entry.name));
    check(data, "arquivo público");
    for (const [name, value] of Object.entries(process.env)) {
      if (
        /(?:MFA_KEY|SECRET|PASSWORD|TOKEN|PRIVATE_KEY)$/.test(name) &&
        value?.length >= 16 &&
        data.includes(value)
      ) {
        findings++;
        console.error("Valor de ambiente em arquivo público");
      }
    }
  }
}
console.log({
  historicalFixtures,
  files: files.length,
  objects: objects.length,
  assets,
  findings,
});
if (findings) process.exitCode = 1;
