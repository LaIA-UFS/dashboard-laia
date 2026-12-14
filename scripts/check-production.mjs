import { readState } from "../lib/portal/store.ts";
import { getResponseStoreConfig } from "../lib/forms/response-store.ts";
import { getNotionConfig } from "../lib/notion/config.ts";
import { fetchNotionRows } from "../lib/notion/client.ts";
import { buildNotionDatabase } from "../lib/notion/transform.ts";
import { syncDirectory } from "../lib/portal/accounts.ts";

if (process.env.VERCEL_ENV === "production") {
  const cfg = getNotionConfig();
  if (
    !cfg.token ||
    !/^[a-f0-9]{64}$/i.test(process.env.MFA_KEY??"") || process.env.MFA_KEY===process.env.SESSION_SECRET ||
    !process.env.NOTION_FORM_TOKEN ||
    !process.env.CRON_SECRET ||
    !process.env.GOOGLE_REFRESH_TOKEN ||
    !process.env.INSTITUTIONAL_EMAIL?.trim() ||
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
  const profileSchema = await fetch(
    "https://api.notion.com/v1/data_sources/" + cfg.members,
    {
      headers: {
        Authorization: "Bearer " + process.env.NOTION_FORM_TOKEN.trim(),
        "Notion-Version": "2025-09-03",
      },
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!profileSchema.ok)
    throw Error("A integração de perfil não acessa o Notion");
  const { properties } = await profileSchema.json();
  if (
    ![
      "Suspenso",
      "Name",
      "Phone",
      "Email",
      "Foto de perfil",
      "Curso",
      "Período",
      "Link profissional",
      "Link acadêmico",
      "Disponibilidade semanal",
    ].every((k) => properties[k])
  )
    throw Error("Esquema do perfil incompleto");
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
