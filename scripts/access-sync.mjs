import { readFile } from "node:fs/promises";
import { getNotionConfig } from "../lib/notion/config.ts";
import { fetchNotionRows } from "../lib/notion/client.ts";
import { buildNotionDatabase } from "../lib/notion/transform.ts";
import { syncDirectory } from "../lib/portal/accounts.ts";
const config = getNotionConfig();
let data;
if (config.token) {
  const rows = await fetchNotionRows(config);
  data = buildNotionDatabase(rows.members, rows.projects, {
    syncedAt: new Date().toISOString(),
    membersDataSourceId: config.members,
    projectsDataSourceId: config.projects,
  });
} else {
  data = JSON.parse(await readFile("db/db.json", "utf8"));
  if (
    data.notion?.membersDataSourceId !== config.members ||
    data.notion?.projectsDataSourceId !== config.projects
  )
    throw Error("Origem incorreta");
}
await syncDirectory(data.membros, data.projetos);
console.log("Sincronização de acessos concluída.");
