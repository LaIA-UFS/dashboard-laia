import { courseCounts } from "@/lib/courses";
import { currentScore } from "@/lib/portal/performance";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { cache } from "react";
import { createHash } from "node:crypto";
import { unstable_cache } from "next/cache";
import { getNotionConfig } from "@/lib/notion/config";
import { fetchNotionRows } from "@/lib/notion/client";
import { buildNotionDatabase } from "@/lib/notion/transform";
import { requireDashboard } from "@/lib/auth/session";
import {
  createResponseStore,
  getResponseStoreConfig,
} from "@/lib/forms/response-store";
import { applyDashboardResponses } from "@/lib/forms/dashboard-overlay";
import {
  normalizeNameKey,
  rawAnalysesToAnalyses,
  rawMemberToMember,
  rawProjectToProject,
} from "@/lib/mappers/member";
import type {
  DashboardData,Member,
  RawDashboardAnalyses,
  RawMember,
  RawProject,
} from "@/lib/types";

function availabilityWeight(value: string | null) {
  const text = value?.toLowerCase() ?? "";
  if (text.includes("9 a 12") || text.includes("mais")) return 3;
  if (text.includes("6 a 8")) return 2;
  if (text.includes("menos")) return 1;
  return 0;
}

function compareMembersForProjectPriority(a: Member, b: Member) {
  const scoreDiff = (b.notaTecnica ?? -1) - (a.notaTecnica ?? -1);
  if (scoreDiff !== 0) return scoreDiff;

  const availabilityDiff =
    availabilityWeight(b.disponibilidade) - availabilityWeight(a.disponibilidade);
  if (availabilityDiff !== 0) return availabilityDiff;

  return a.nome.localeCompare(b.nome, "pt-BR");
}

function priority(members:Member[]){
 const order=members.map((_,i)=>i).sort((a,b)=>compareMembersForProjectPriority(members[a],members[b]));
 for(const m of members)m.notaTecnica=null;
 return order;
}
const DB_PATH = path.join(process.cwd(), "db", "db.json");

interface DatabaseFile {
  membros: RawMember[];
  projetos: RawProject[];
  analises?: RawDashboardAnalyses;
  notion?: {
    syncedAt: string;
    membersDataSourceId: string;
    projectsDataSourceId: string;
  };
}

export class MemberServiceError extends Error {
  constructor(
    message: string,
    public status = 500,
    public details?: unknown,
  ) {
    super(message);
    this.name = "MemberServiceError";
  }
}

function isErrorWithCode(error: unknown): error is Error & { code: string } {
  return (
    error instanceof Error &&
    typeof (error as { code?: unknown }).code === "string"
  );
}

export async function readDatabase(): Promise<DatabaseFile> {
  const config = getNotionConfig();
  if (config.token) {
    // Only source data is shared. Authorization stays outside the cache.
    return unstable_cache(
      async () => {
        const rows = await fetchNotionRows(config);
        return buildNotionDatabase(rows.members, rows.projects, {
          syncedAt: new Date().toISOString(),
          membersDataSourceId: config.members,
          projectsDataSourceId: config.projects,
        });
      },
      ["laia-notion-v2", config.members, config.projects],
      { revalidate: 30, tags: ["laia-notion"] },
    )();
  }
  if (process.env.VERCEL)
    throw new MemberServiceError("Fonte de dados indisponível.");
  const fileContent = await readFile(DB_PATH, "utf-8");
  const parsed = JSON.parse(fileContent) as Partial<DatabaseFile>;

  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.membros)) {
    throw new MemberServiceError("Formato invalido em db/db.json.");
  }

  if (
    !parsed.notion ||
    parsed.notion.membersDataSourceId !== config.members ||
    parsed.notion.projectsDataSourceId !== config.projects
  ) {
    throw new MemberServiceError(
      "Sincronize as bases da LaIA antes de abrir o dashboard.",
    );
  }

  return {
    membros: parsed.membros as RawMember[],
    projetos: Array.isArray(parsed.projetos)
      ? (parsed.projetos as RawProject[])
      : [],
    analises: parsed.analises as RawDashboardAnalyses | undefined,
    notion: parsed.notion,
  };
}

function toServiceError(error: unknown): MemberServiceError {
  if (error instanceof MemberServiceError) {
    return error;
  }

  if (error instanceof SyntaxError) {
    return new MemberServiceError("O arquivo db/db.json contem JSON invalido.");
  }

  if (isErrorWithCode(error)) {
    if (error.code === "ENOENT") {
      return new MemberServiceError("O arquivo db/db.json nao foi encontrado.");
    }

    return new MemberServiceError(
      "Nao foi possivel acessar o arquivo db/db.json.",
      500,
      { code: error.code },
    );
  }

  if (error instanceof Error) {
    return new MemberServiceError(error.message);
  }

  return new MemberServiceError("Erro inesperado ao processar membros.");
}

export const getDashboardData = cache(async (): Promise<DashboardData> => {
  const { user, state } = await requireDashboard();
  try {
    let database: DatabaseFile = user.trial
      ? {
          membros: Object.values(state.users)
            .filter((p) => p.id !== "root")
            .map(
              (p) =>
                ({
                  "Nome Completo": p.name,
                  notionId: p.id,
                  Status: p.position,
                  "Áreas de atuação": p.teams,
                }) as RawMember,
            ),
          projetos: state.projects.map(
            (p) =>
              ({
                "Nome do Projeto": p.name,
                "Nome do Projeto Original": p.name,
                notionId: p.id,
                Time: Object.values(state.users)
                  .filter((p) => p.id !== "root")
                  .map((p) => p.name),
                Status: "Em andamento",
              }) as RawProject,
          ),
          notion: {
            syncedAt: new Date().toISOString(),
            membersDataSourceId: "",
            projectsDataSourceId: "",
          },
        }
      : await readDatabase();
    const storage = !user.trial && user.role === "EXECUTIVE" ? getResponseStoreConfig() : null;
    let formsStatus: "connected" | "unavailable" | "unconfigured" = storage
      ? "connected"
      : "unconfigured";
    if (storage) {
      try {
        const sourceId = getNotionConfig().members;
        const ids = database.membros.flatMap((member) =>
          member.notionId ? [member.notionId] : [],
        );
        const responses = await unstable_cache(
          async () => [
            ...(await createResponseStore(storage, sourceId).readMany(ids)),
          ],
          ["laia-form-responses-v1", sourceId, storage.url, ...ids],
          { revalidate: 30, tags: ["laia-forms"] },
        )();
        database = applyDashboardResponses(database, new Map(responses));
      } catch {
        formsStatus = "unavailable";
      }
    }

    const members = database.membros.map(rawMemberToMember);
    for (const account of Object.values(state.users)) {
      if (account.local)
        members.push(
          rawMemberToMember({
            "Nome Completo": account.name,
            Status: account.position,
            Entrada: account.since,
            notionId: account.id,
          } as RawMember),
        );
    }
    const now = Date.now();
    for (const m of members) {
      m.notaTecnica = null;
      const u = state.users[m.notionId ?? ""];
      if (
        u &&
        (user.role === "EXECUTIVE" ||
          u.teams.some((team) => user.teams.includes(team)))
      )
        m.notaTecnica = currentScore(state, u.id, now);
      if (u?.override || u?.local) {
        m.areasAtuacao = u.teams;
        m.status = u.position;
        m.entrada = u.since;
      }
    }
    if (user.role === "DIRECTOR") {
      const scoped = members.filter((m) =>
        state.users[m.notionId ?? ""]?.teams.some((team) =>
          user.teams.includes(team),
        ),
      );
      const names = new Set(scoped.map((m) => m.nome));
      const projectOrder=priority(scoped);
      const safe = scoped.map((m) =>
        rawMemberToMember({
          "Nome Completo": m.nome,
          Status: m.status,

          "Áreas de atuação": m.areasAtuacao,
          "Projetos Atuais Em Andamento": m.projetosAtuais,
          "Projetos Finalizados": m.projetosFinalizados,
          "Projetos Coordenados": m.projetosCoordenados,
        } as RawMember),
      );
      const projects = database.projetos.map((p) =>
        rawProjectToProject(
          {
            ...p,
            Time: Array.isArray(p.Time)
              ? p.Time.filter((n) => names.has(n))
              : [],
            Responsável: names.has(p.Responsável ?? "") ? p.Responsável : null,
            notionUrl: undefined,
          },
          (name) => safe.find((m) => m.nome === name)?.slug ?? null,
        ),
      );
      return {
        members: safe,projectOrder,
        projects,
        analyses: rawAnalysesToAnalyses(undefined),
        source: {
          mode: getNotionConfig().token ? "live" : "snapshot",
          syncedAt: database.notion!.syncedAt,
          revision: createHash("sha256")
            .update(JSON.stringify([safe, projects,projectOrder]))
            .digest("hex")
            .slice(0, 20),
        },
      };
    }
    const resumo = (database.analises?.resumo ?? []).filter(
      (row) => row.Métrica !== "Média da nota técnica",
    );
    const projectOrder=priority(members);
    const analyses={...database.analises,resumo,porCurso:courseCounts(members),notaTecnicaPorMaturidade:[]};
    const membersByNameKey = new Map(
      members.map((member) => [
        normalizeNameKey(member.nomeOriginal),
        member.slug,
      ]),
    );

    const resolveMemberSlug = (name: string | null) => {
      if (!name) {
        return null;
      }

      return membersByNameKey.get(normalizeNameKey(name)) ?? null;
    };

    return {
      source: {
        mode: getNotionConfig().token ? "live" : "snapshot",
        formsStatus,
        syncedAt: database.notion!.syncedAt,
        revision: createHash("sha256")
          .update(
            JSON.stringify({
              members,projectOrder,
              projects: database.projetos,
              analyses,
              formsStatus,
            }),
          )
          .digest("hex")
          .slice(0, 20),
      },
      members,projectOrder,
      projects: database.projetos.map((project) =>
        rawProjectToProject(project, resolveMemberSlug),
      ),
      analyses: rawAnalysesToAnalyses(analyses),
    };
  } catch (error) {
    throw toServiceError(error);
  }
});

export async function getMemberBySlug(slug: string) {
  const { members } = await getDashboardData();
  const member = members.find((item) => item.slug === slug);

  if (!member) {
    throw new MemberServiceError("Membro nao encontrado.", 404);
  }

  return member;
}
