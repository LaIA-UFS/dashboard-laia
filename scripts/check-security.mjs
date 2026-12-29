import { hash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const git = (...args) =>
  execFileSync("git", args, { maxBuffer: 128 * 1024 * 1024 }).toString();
// No paths, object contents or child-process buffers in public failure logs.
process.on("uncaughtException", () => {
  console.error("Verificação interrompida. Confira o ambiente e os objetos Git.");
  process.exitCode = 1;
});
const mode = process.argv[2] || "--all";
if (!["--staged", "--message", "--history", "--source", "--assets", "--all"].includes(mode)) throw Error("Modo inválido");
const indicators = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:gh[pousr]_[\w]{32,}|github_pat_[\w]{60,}|ntn_[\w-]{35,}|GOCSPX-[\w-]{20,}|1\/\/[\w-]{40,})\b/,
  /(?:LAIA_BACKUP_SECRET|LAIA_METRICS_KEY|LAIA_RESTORE_TOKEN|MFA_KEY|SESSION_SECRET|NOTION_(?:FORM_)?TOKEN|UPSTASH_REDIS_REST_TOKEN|KV_REST_API_TOKEN|GOOGLE_(?:REFRESH_TOKEN|CLIENT_SECRET)|VAPID_PRIVATE_KEY|CRON_SECRET)[ \t]*[:=][ \t]*["']?[A-Za-z0-9+_/.-]{22,}/,
  /(?:redis|rediss|postgresql):\/\/[^/\s]+:[^/\s]+@/i,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bAIza[\w-]{35}\b|\b(?:npm_|vercel_)[\w-]{32,}\b/,
  /\bNEXT_PUBLIC_\w*(?:TOKEN|PASSWORD|PRIVATE_KEY|SECRET|DATABASE_URL|REDIS_URL|API_KEY)\b/i,
  /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/,
  /["'](?:client_secret|private_key|refresh_token|access_token|SESSION_SECRET)["']\s*:\s*["'][A-Za-z0-9+_/.$=-]{24,}["']/i,
  /\b[\w.+-]+@(?:gmail\.com|hotmail\.com|outlook\.com|yahoo\.com(?:\.br)?|academico\.ufs\.br)\b/i,
  /["'](?:Nome Completo|CPF|Matrícula)["']\s*:\s*["'][^"']+["'][^{}]{0,350}["'](?:Email|E-mail|Telefone|Phone|CPF|Matrícula)["']\s*:\s*["'][^"']+["']/i,
];
import { privatePath } from "./private-path.mjs";
const badPath =
  /(?:^|\/)(?:\.env(?!\.example$)(?:\..*)?|\.npmrc|credentials.*\.json|client_secret.*\.json|.*\.(?:pem|key|p12|sqlite3?|sql|dump|bundle|bak|pfx|jks|db|kdbx|log|har|csv|xlsx?|zip|patch|diff))$|^public\/(?:.*\.(?:map|xlsx?|csv|pdf|zip|docx?))$/i;
// Fingerprints of immutable commits. Never exempt the address in files or new commits.
const reviewed = new Set([
  "7d55ccdca88247708689ed050ff7c5896cf74e1cf0f124514dbe4b81c7b3eace",
  "548b9bbab992cf7ba32c00cf05f5175f92c5e8b3012ca8bd16dbcfd98aeb1a13",
  "f30a10f8dd46c7f53ebc00d493338a3a515e6e6bbc72cb1937c23dbb1f42b42d",
  "75c5be7f8773f3b212c9b8a5cd0c064a3ac72e989ea8e97bc058922ece547d6a",
  "4dda1b89828df191a9d9850dc4fe5d8645b1cffd81ba3936ff7d1192e8a0cd4b",
  "11dcff9054456c51a73e0c5c7d6680c1d21b571c657c3cdda4cbd426e7e0478c",
  "2ac43bfea19da3d604bf20491e92d82d28ec41903c08561d14b93f9a53563cbc",
  "094442c3fb8232f8e51f323dd71bcf7c7bdc4f2a596b5ec5bff512d59587f88f",
]);
let historicalIdentities = 0;
function checkIdentity(line, sha = "") {
  const email = /<([^<>]+)>/.exec(line)?.[1];
  if (email === "noreply@github.com") return;
  if (email && /^[^@\s]+@(?:users\.noreply\.github\.com|noreply\.github\.com|example\.invalid)$/i.test(email)) return;
  if (sha && reviewed.has(hash("sha256", sha))) {
    historicalIdentities++;
    return;
  }
  findings++;
  console.error("Use o endereço privado noreply do GitHub na autoria.");
}
let findings = 0,
  historicalFixtures = 0;
function check(data, scope, path, historical = false) {
  if (data.subarray(0, 8192).includes(0)) {
    if (data[0] === 255 && data[1] === 254) data = Buffer.from(data.toString("utf16le"));
    else return;
  }
  const source = data.toString("utf8");
  for (const [index, pattern] of indicators.entries())
    for (const [match] of source.matchAll(
      new RegExp(pattern.source, pattern.flags + "g"),
    )) {
      // Only the reviewed historical fixtures, never an exemption for current files.
      if (
        historical && path === "tests/forms.test.mjs" &&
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
function inspectPath(path) {
  if (privatePath(path) || badPath.test(path)) {
    findings++;
    console.error("Caminho sensível bloqueado");
  }
}
let files = [], objects = [], sourceFiles = 0;
if (mode === "--message") check(readFileSync(process.argv[3]), "Mensagem");
if (mode === "--staged") {
  for (const key of ["GIT_AUTHOR_IDENT","GIT_COMMITTER_IDENT"])
    checkIdentity(git("var", key));
}
if (mode === "--source") {
  for (const dir of ["app", "components", "lib", "scripts", "tests", "hooks", "public"]) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, {recursive:true, withFileTypes:true})) {
      if (entry.isSymbolicLink()) throw Error();
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath,entry.name);
      inspectPath(path);
      sourceFiles++;
      check(readFileSync(path), "Código");
    }
  }
  for (const entry of readdirSync(".", {withFileTypes:true})) {
    if (entry.isFile() && privatePath(entry.name)) inspectPath(entry.name);
    else if (entry.isFile() && /\.(?:[cm]?[jt]sx?|json)$/.test(entry.name)) {
      inspectPath(entry.name);
      sourceFiles++;
      check(readFileSync(entry.name), "Configuração");
    }
  }
}
if (["--staged", "--history", "--all"].includes(mode)) {
  // Read the index itself, including forced additions and partially staged files.
  files = git("ls-files", "--stage", "-z").split("\0").filter(Boolean);
  const byId = new Map();
  for (const entry of files) {
    const [type, sha, stage] = entry.slice(0, entry.indexOf("\t")).split(" ");
    const path = entry.slice(entry.indexOf("\t") + 1);
    inspectPath(path);
    if (stage !== "0" || !["100644", "100755"].includes(type)) throw Error("Entrada Git não permitida");
    byId.set(sha, path);
  }
  const current = new Set(byId.keys());
  if (mode !== "--staged") {
    const list = git("rev-list", "--objects", "--all", "HEAD").trim().split("\n");
    for (const line of list) {
      const [sha, ...parts] = line.split(" ");
      const path = parts.join(" ");
      inspectPath(path);
      if (!byId.has(sha)) byId.set(sha, path);
    }
  }
  objects = [...byId.keys()];
  for (let start = 0; start < objects.length; start += 32) {
    const ids = objects.slice(start, start + 32);
    const batch = execFileSync("git", ["cat-file", "--batch"], {
      input: ids.join("\n") + "\n", maxBuffer: 128 * 1024 * 1024,
    });
    let offset = 0;
    for (const id of ids) {
      const end = batch.indexOf(10, offset);
      const [sha, type, length] = batch.toString("ascii", offset, end).split(" ");
      if (sha !== id || !Number.isSafeInteger(Number(length))) throw Error("Leitura Git incompleta");
      offset = end + 1;
      const raw = batch.subarray(offset, offset + Number(length));
      if (type === "commit" || type === "tag") {
        const text = raw.toString("utf8");
        const split = text.indexOf("\n\n");
        if (split < 0) throw Error();
        const headers = text.slice(0,split).replace(/^(author|committer|tagger) .*$/gm, line => {
          checkIdentity(line, id);
          return line.replace(/<[^<>]+>/, "<>");
        });
        check(Buffer.from(headers + text.slice(split)), "Git");
      } else if (type === "blob") check(raw, "Git", byId.get(id), !current.has(id));
      offset += Number(length) + 1;
    }
  }
}
let assets = 0;
if (mode === "--assets" || mode === "--all")
for (const dir of ["public", ".next/static", ".next/server/app"]) {
  if (!existsSync(dir)) throw Error("Execute o build antes da verificação");
  for (const entry of readdirSync(dir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (entry.isSymbolicLink()) throw Error("Link simbólico nos artefatos");
    if (!entry.isFile()) continue;
    if (dir === ".next/server/app" && !/\.(html|rsc|body|segment\.rsc)$/.test(entry.name)) continue;
    inspectPath(join(entry.parentPath, entry.name));
    assets++;

    if (entry.name.endsWith(".map")) {
      findings++;
      console.error("Source map público");
    }
    const data = readFileSync(join(entry.parentPath, entry.name));
    check(data, "arquivo público");
    for (const [name, value] of Object.entries(process.env)) {
      if (
        /(?:LAIA_METRICS_KEY|MFA_KEY|SECRET|PASSWORD|PASSWORD_HASH|TOKEN|PRIVATE_KEY|API_KEY|DATABASE_URL)$/.test(name) &&
        value?.length >= 16 &&
        data.includes(value)
      ) {
        findings++;
        console.error("Valor de ambiente em arquivo público");
      }
    }
  }
}
if (historicalIdentities) console.warn("Metadados pessoais antigos preservados. A remoção segue pendente.");
console.log({
  historicalIdentities,
  historicalFixtures,
  files: files.length, sourceFiles,
  objects: objects.length,
  assets,
  findings,
});
if (findings) process.exitCode = 1;
