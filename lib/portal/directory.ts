import { readState } from "./store";
import { syncDirectory } from "./accounts";
import { getNotionConfig } from "../notion/config";
import { fetchNotionRows } from "../notion/client";
import { notionId, buildNotionDatabase } from "../notion/transform";

let updating: Promise<void> | undefined;
export async function freshState() {
  if (process.env.VERCEL_ENV === "preview") throw Error("Prévia sem acesso institucional");
  const s = await readState();
  if (Date.now() - (s.synced ?? 0) < 60000) return s;
  const cfg = getNotionConfig();
  if (!cfg.token) {
    if (process.env.VERCEL) throw Error("Notion indisponível");
    return s;
  }
  updating ??= (async () => {
    const rows = await fetchNotionRows(cfg);
    const data = buildNotionDatabase(rows.members, rows.projects, {
      syncedAt: new Date().toISOString(),
      membersDataSourceId: cfg.members,
      projectsDataSourceId: cfg.projects,
    });
    const contacts = new Map(
      rows.members.map((r) => [notionId(r.url), r.contact]),
    );
    await syncDirectory(
      data.membros.map((m) => ({
        ...m,
        contact: String(contacts.get(m.notionId!) || "")
          .trim()
          .toLowerCase(),
      })),
      data.projetos,
    );
  })().finally(() => {
    updating = undefined;
  });
  await updating;
  return readState();
}
