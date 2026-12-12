import { readState } from "../lib/portal/store.ts";
import { getResponseStoreConfig } from "../lib/forms/response-store.ts";
import { getNotionConfig } from "../lib/notion/config.ts";
import { fetchNotionRows } from "../lib/notion/client.ts";
import { buildNotionDatabase } from "../lib/notion/transform.ts";
import { syncDirectory } from "../lib/portal/accounts.ts";

if (process.env.VERCEL_ENV === "production") {
  const cfg = getNotionConfig();
  if (
    !cfg.token || !process.env.INSTITUTIONAL_EMAIL?.trim() ||
    !getResponseStoreConfig() ||
    !process.env.ADMIN_PASSWORD_HASH ||
    (process.env.SESSION_SECRET?.length ?? 0) < 32
  )
    throw Error("Configuração de produção incompleta");
  const rows = await fetchNotionRows(cfg);
  const data = buildNotionDatabase(rows.members, rows.projects, {
    syncedAt: new Date().toISOString(),
    membersDataSourceId: cfg.members,
    projectsDataSourceId: cfg.projects,
  });
  const before = await readState();
  if (!before.rev) await syncDirectory(data.membros, data.projetos);
  const state = await readState();
  if (!state.rev || !state.users.root || Object.keys(state.users).length < 2)
    throw Error("Não foi possível validar os acessos no Redis");
  console.log(
    "Notion e Redis disponíveis. Contas individuais:",
    Object.keys(state.users).length - 1,
  );
}
