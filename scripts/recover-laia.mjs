// Offline check by default. Never use the application's live database credentials here.
import { readFileSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { decryptArchive, validate } from "../lib/portal/vault.ts";
import { getResponseStoreConfig } from "../lib/forms/response-store.ts";

export async function recover(archive, run) {
  validate(archive);
  const key = archive.portal + "state";
  const state = JSON.parse(new Map(archive.entries).get(key));
  if (
    Object.keys(state.sessions).length ||
    state.claims?.length ||
    state.subscriptions?.length
  )
    throw Error("Sessões ativas");
  if ((await run(["DBSIZE"])) !== 0) throw Error("Destino não vazio");
  const entries = [...archive.entries].sort(
    ([a], [b]) => Number(a === key) - Number(b === key),
  );
  for (const [k, v] of entries) {
    if (
      (await run(["SET", k, v, "NX"])) !== "OK" ||
      (await run(["GET", k])) !== v
    )
      throw Error("Falha de conferência");
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const args = process.argv.slice(2);
    const restore = args[0] === "--restore-empty";
    if (restore) args.shift();
    if (!args.length) throw Error();
    const root = fileURLToPath(new URL("../", import.meta.url));
    const data = Buffer.concat(
      args.map((p) => {
        const rel = relative(root, resolve(p));
        if (!isAbsolute(rel) && !rel.startsWith("..")) throw Error();
        return readFileSync(p);
      }),
    );
    const archive = decryptArchive(data);
    if (restore) {
      const { LAIA_RESTORE_TOKEN: token, LAIA_RESTORE_URL: url } = process.env;
      const config = getResponseStoreConfig({
        UPSTASH_REDIS_REST_URL: url,
        UPSTASH_REDIS_REST_TOKEN: token,
      });
      if (
        !config ||
        !new URL(config.url).hostname.endsWith(".upstash.io") ||
        config.url === getResponseStoreConfig()?.url
      )
        throw Error();
      await recover(archive, async (args) => {
        const r = await fetch(config.url, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(20000),
          headers: {
            Authorization: "Bearer " + config.token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(args),
        });
        if (!r.ok) throw Error();
        return (await r.json()).result;
      });
    }
    console.log(
      restore ? "Restauração conferida" : "Cópia íntegra",
      new Date(archive.at).toISOString(),
      archive.entries.length,
    );
  } catch {
    console.error(
      "Falha ao verificar ou restaurar. Confira as partes, a chave e o destino. Não conecte um destino incompleto.",
    );
    process.exitCode = 1;
  }
}
