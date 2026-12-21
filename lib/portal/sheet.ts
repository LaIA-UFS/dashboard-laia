import { createHash } from "node:crypto";
import { readState, transact } from "./store.ts";
import { accessToken } from "./meet.ts";
import type { State, Meeting } from "./model.ts";

const owner = "laia@dcomp.ufs.br";
const sheetId = 826401,
  title = "Frequência • LaIAMAP",
  marker = "LaIAMAP • Auditoria de frequência v1";
export const auditScopes = [
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.metadata.readonly",
];
const hash = (x: string) => createHash("sha256").update(x).digest("hex");
export function safePermissions(
  file: {
    permissions?: {
      type: string;
      role: string;
      emailAddress?: string;
      deleted?: boolean;
    }[];
    trashed?: boolean;
    mimeType?: string;
  },
  allowed: string[],
) {
  const list = file.permissions;
  return (
    !!list &&
    !file.trashed &&
    file.mimeType === "application/vnd.google-apps.spreadsheet" &&
    list.some((p) => p.role === "owner" && p.emailAddress === owner) &&
    list.every(
      (p) =>
        !p.deleted &&
        p.type === "user" &&
        !!p.emailAddress &&
        (p.emailAddress === owner ||
          allowed.includes(p.emailAddress.toLowerCase())),
    )
  );
}
const palette: Record<string, string> = {
  Presente: "D5F5E9",
  "Falta injustificada": "FFE0E1",
  "Falta justificada": "DBECFF",
  "Presença parcial": "FFF0C8",
  "Justificativa em análise": "EAE1FF",
  Pendente: "F2F1FE",
  "Não convocado": "EEF1F6",
  Cancelada: "E3E6EF",
  "Sem controle": "EEF1F6",
};
function rgb(hex: string) {
  return {
    red: parseInt(hex.slice(0, 2), 16) / 255,
    green: parseInt(hex.slice(2, 4), 16) / 255,
    blue: parseInt(hex.slice(4), 16) / 255,
  };
}
function cell(value: string, header = false, note = "", base = "FFFFFF") {
  return {
    userEnteredValue: { stringValue: value },
    note,
    userEnteredFormat: {
      backgroundColor: rgb(header ? "30245D" : palette[value] || base),
      textFormat: {
        bold: header,
        foregroundColor: rgb(header ? "FFFFFF" : "27324B"),
        fontSize: 10,
      },
      wrapStrategy: "WRAP",
      horizontalAlignment: "CENTER",
      verticalAlignment: "MIDDLE",
    },
  };
}
function status(m: Meeting, id: string) {
  const r = m.records[id];
  if (m.cancelled) return "Cancelada";
  if (m.monitor === false) return "Sem controle";
  if (!r) return "Não convocado";
  return r.status === "Ausente"
    ? m.optional
      ? "Não convocado"
      : "Falta injustificada"
    : r.status;
}
export function matrix(s: Pick<State, "meetings" | "users">) {
  const names = new Map<string, string>();
  for (const u of Object.values(s.users))
    if (u.id !== "root" && !u.local && !u.detached && u.status === "ACTIVE")
      names.set(u.id, u.name);
  const meetings = [...s.meetings].sort((a, b) =>
    (a.date + a.time + a.id).localeCompare(b.date + b.time + b.id),
  );
  for (const m of meetings)
    for (const [id, r] of Object.entries(m.records))
      if (id !== "root" && !s.users[id]?.local)
        names.set(id, s.users[id]?.name || r.name || "Cadastro arquivado");
  const members = [...names].sort(
    ([a, x], [b, y]) => x.localeCompare(y, "pt-BR") || a.localeCompare(b),
  );
  const headers = [
    "Reunião",
    "Data",
    "Horário (Brasília)",
    "Diretoria",
    "Participação",
  ];
  return [
    {
      values: [
        ...headers.map((x) => cell(x, true)),
        ...members.map(([id, name]) =>
          cell(name, true, "Integrante · " + hash(id).slice(0, 20)),
        ),
      ],
    },
    ...meetings.map((m, i) => {
      const base = i % 2 ? "F4F6FB" : "FFFFFF";
      return {
        values: [
          cell(m.title, false, "Reunião · " + hash(m.id).slice(0, 20), base),
          ...[
            m.date.split("-").reverse().join("/"),
            m.time + (m.end ? " – " + m.end.slice(11) : ""),
            m.team || m.kind,
            m.cancelled
              ? "Cancelada"
              : m.monitor === false
                ? "Sem controle"
                : m.optional
                  ? "Facultativa"
                  : "Obrigatória",
          ].map((x) => cell(x, false, "", base)),
          ...members.map(([id]) => cell(status(m, id))),
        ],
      };
    }),
  ];
}
type Tab = {
  properties: {
    sheetId: number;
    title: string;
    gridProperties: { rowCount: number; columnCount: number };
  };
  protectedRanges?: {
    description: string;
    warningOnly?: boolean;
    range: { sheetId: number };
    unprotectedRanges?: unknown[];
    editors?: {
      users?: string[];
      groups?: string[];
      domainUsersCanEdit?: boolean;
    };
  }[];
};
export function sheetRequests(rows: ReturnType<typeof matrix>, tabs: Tab[]) {
  const tab = tabs.find((t) => t.properties.sheetId === sheetId);
  const lock = tab?.protectedRanges?.find((p) => p.description === marker);
  if (
    tab &&
    (!lock ||
      tab.properties.title !== title ||
      lock.warningOnly ||
      lock.unprotectedRanges?.length ||
      lock.range.sheetId !== sheetId ||
      Object.keys(lock.range).length !== 1 ||
      lock.editors?.domainUsersCanEdit ||
      lock.editors?.groups?.length ||
      lock.editors?.users?.some((u) => u !== owner))
  )
    throw Error("protection");
  const rowCount = Math.max(
      rows.length + 1,
      tab?.properties.gridProperties.rowCount || 40,
    ),
    columnCount = Math.max(
      rows[0].values.length,
      tab?.properties.gridProperties.columnCount || 6,
    );
  const properties = {
    sheetId,
    title,
    gridProperties: {
      rowCount,
      columnCount,
      frozenRowCount: 1,
      frozenColumnCount: 1,
      hideGridlines: true,
    },
  };
  const dims = (
    dimension: string,
    startIndex: number,
    endIndex: number,
    pixelSize: number,
  ) => ({
    updateDimensionProperties: {
      range: { sheetId, dimension, startIndex, endIndex },
      properties: { pixelSize },
      fields: "pixelSize",
    },
  });
  return [
    ...(tab
      ? [
          {
            updateSheetProperties: {
              properties,
              fields:
                "gridProperties.rowCount,gridProperties.columnCount,gridProperties.frozenRowCount,gridProperties.frozenColumnCount,gridProperties.hideGridlines",
            },
          },
        ]
      : [
          { addSheet: { properties } },
          {
            addProtectedRange: {
              protectedRange: {
                range: { sheetId },
                description: marker,
                warningOnly: false,
                editors: { users: [owner] },
              },
            },
          },
        ]),
    {
      updateCells: {
        range: { sheetId },
        rows,
        fields: "userEnteredValue,userEnteredFormat,note",
      },
    },
    dims("COLUMNS", 0, 1, 235),
    dims("COLUMNS", 1, 5, 145),
    dims("COLUMNS", 5, columnCount, 175),
    dims("ROWS", 0, 1, 72),
    dims("ROWS", 1, rowCount, 52),
  ];
}
async function sync() {
  const id = process.env.ATTENDANCE_SHEET_ID;
  const allowed = process.env.ATTENDANCE_AUDITORS?.split(",").map((x) =>
    x.toLowerCase().trim(),
  );
  if (
    !id ||
    !allowed?.length ||
    !/^[\w-]+$/.test(id) ||
    process.env.VERCEL_ENV !== "production"
  )
    return;
  const lease = Date.now() + 50000;
  const claimed = await transact((s) => {
    if (!s.meetToken || !s.sheetAccess) return false;
    if ((s.sheetLease || 0) > Date.now()) {
      s.sheetPending = true;
      return false;
    }
    delete s.sheetPending;
    s.sheetLease = lease;
    return true;
  });
  if (!claimed) return;
  let message = "Falha na sincronização. Verifique as permissões do Google.",
    ok = false;
  try {
    const s = await readState();
    const token = await accessToken(s.meetToken);
    const signal = AbortSignal.timeout(28000);
    async function request(url: string, body?: unknown) {
      const r = await fetch(url, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: "error", cache: "no-store",
        signal,
      });
      if (!r.ok) throw Error("HTTP " + r.status);
      return r.json();
    }
    const base = "https://sheets.googleapis.com/v4/spreadsheets/" + id;
    const metadata = await request(
      base +
        "?fields=sheets(properties(sheetId,title,gridProperties),protectedRanges(description,range,editors,unprotectedRanges,warningOnly))",
    );
    const rows = matrix(s),
      requests = sheetRequests(rows, metadata.sheets);
    const file = await request(
      "https://www.googleapis.com/drive/v3/files/" +
        id +
        "?fields=trashed,mimeType,permissions(type,role,emailAddress,deleted)",
    );
    if (!safePermissions(file, allowed)) {
      message = "Envio bloqueado. Revise o compartilhamento da planilha.";
      throw Error("sharing");
    }
    const current = await readState();
    if (
      current.sheetLease !== lease ||
      current.meetToken !== s.meetToken ||
      !current.sheetAccess
    )
      throw Error("changed");
    await request(base + ":batchUpdate", { requests });
    ok = true;
    message =
      "Sincronizada · " +
      (rows.length - 1) +
      " reuniões · " +
      (rows[0].values.length - 5) +
      " integrantes";
  } catch (e) {
    console.warn(
      "Auditoria de frequência",
      e instanceof Error &&
        /^(HTTP \d+|sharing|changed|protection)$/.test(e.message)
        ? e.message
        : "indisponível",
    );
  }
  return await transact((s) => {
    if (s.sheetLease === lease) {
      delete s.sheetLease;
      s.sheetResult = { ok, message, at: Date.now() };
      return !!s.sheetPending && ok;
    }
    return false;
  });
}
export async function syncSheet() {
  try {
    if (await sync()) await sync();
  } catch {
    console.warn("Sincronização de frequência pendente");
  }
}
