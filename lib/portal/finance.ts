import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { check, Problem } from "./accounts.ts";
import { safePermissions } from "./sheet.ts";
import { accessToken } from "./meet.ts";
import { feeText, paidButton } from "./finance-email.ts";
import { deliver, origin, DeliveryUnknown } from "./mail.ts";
import { notify } from "./access.ts";
import { readState, transact } from "./store.ts";
import {
  months,
  paid,
  due,
  controlId,
  firstYear,
  title,
  template,
  memberRow,
  marker,
  capacity,
  restyle,
  type SheetInfo,
} from "./finance-sheet.ts";
import type { State, User } from "./model.ts";

const zone = "America/Maceio";
export const period = (date = new Date()) =>
  date.toLocaleDateString("sv-SE", { timeZone: zone }).slice(0, 7);
export const label = (p: string) =>
  months[Number(p.slice(5)) - 1] + " de " + p.slice(0, 4);
export function active(u: User) {
  return (
    u.id !== "root" &&
    !u.local &&
    !u.detached &&
    !u.trial &&
    u.status === "ACTIVE"
  );
}
const key = (u: User) =>
  createHash("sha256")
    .update("finance-v1:" + u.id)
    .digest("hex");
const address = (u: User) =>
  (u.contact || (!u.pending && u.email) || "").trim().toLowerCase();
export function pix() {
  const value = process.env.FINANCE_PIX?.trim();
  check(value && /^[0-9a-f-]{36}$/i.test(value));
  return value;
}
function signature(u: User, p: string) {
  return createHmac("sha256", process.env.SESSION_SECRET!)
    .update(JSON.stringify(["contribution", key(u), p, address(u)]))
    .digest("hex");
}
export function reference(u: User, p: string) {
  return p + "." + signature(u, p);
}
export function reminder(u: User, p: string) {
  const fee = {
    firstName: u.name.trim().split(/\s+/)[0],
    month: label(p),
    pix: pix(),
  };
  return {
    subject: "[LaIA] Contribuição mensal · " + fee.month,
    body: feeText(fee, origin()),
    fee,
    path: "/contribuicao#" + reference(u, p),
  };
}

type Table = string[][];
type Tab = { sheetId: number; title: string };
export async function connect(secret?: string) {
  const id = process.env.FINANCE_SHEET_ID?.trim();
  const allowed = process.env.FINANCE_EDITORS?.trim()
    .toLowerCase()
    .split(",")
    .map((s) => s.trim());
  check(id && /^[\w-]+$/.test(id) && allowed);
  const token = await accessToken(secret);
  const base = "https://sheets.googleapis.com/v4/spreadsheets/" + id;
  async function request(url: string, body?: unknown) {
    // Only repeat safe reads. Never replay a batch mutation on a lost response.
    const read = () =>
      fetch(url, {
        method: body ? "POST" : "GET",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    let r: Response | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        r = await read();
        if (body || (r.status !== 429 && r.status < 500) || attempt === 1)
          break;
        await r.body?.cancel();
      } catch (e) {
        if (body || attempt === 1) throw e;
      }
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
    if (!r) throw Error("network");
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      const index =
        String(e?.error?.message || "").match(/requests\[\d+\]/)?.[0] || "";
      throw new Error("Sheets " + r.status + " " + index);
    }
    return r.json();
  }
  const file = await request(
    "https://www.googleapis.com/drive/v3/files/" +
      id +
      "?fields=trashed,mimeType,permissions(type,role,emailAddress,deleted)",
  );
  if (!safePermissions(file, allowed)) throw Error("sharing");
  return {
    async design(): Promise<SheetInfo[]> {
      const doc = await request(
        base +
          "?fields=sheets(properties(sheetId,title,gridProperties),bandedRanges(bandedRangeId,range),conditionalFormats,charts(chartId,spec))",
      );
      return doc.sheets;
    },
    async tabs(): Promise<Tab[]> {
      const doc = await request(
        base + "?fields=properties(locale),sheets(properties(sheetId,title))",
      );
      if (doc.properties.locale !== "pt_BR") throw Error("locale");
      return doc.sheets.map((s: { properties: Tab }) => s.properties);
    },
    async rows(name: string, range: string): Promise<Table> {
      return (
        (
          await request(
            base +
              "/values/" +
              encodeURIComponent("'" + name + "'!" + range) +
              "?valueRenderOption=UNFORMATTED_VALUE",
          )
        ).values || []
      );
    },
    async write(requests: unknown[]) {
      if (requests.length) await request(base + ":batchUpdate", { requests });
    },
  };
}
type Client = Awaited<ReturnType<typeof connect>>;
const canon = (name: unknown) =>
  String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
// Physical row indices must not change between reading and writing payments.
export function firstMember(rows: Table) {
  const headers = [1, 3].filter((i) =>
    months.every((m, j) => canon(rows[i]?.[j + 2]) === canon(m)),
  );
  if (headers.length !== 1) throw Error("header");
  return headers[0] + 1;
}
export function position(rows: Table, u: User) {
  const id = key(u);
  const start = firstMember(rows);
  const found = rows.findIndex((r, i) => i >= start && r[0] === id);
  if (
    found !== -1 &&
    (canon(rows[found][1]) !== canon(u.name) ||
      rows.findIndex((r, i) => i > found && r[0] === id) !== -1)
  )
    throw Error("identity");
  return found;
}
function cellWrite(
  year: number,
  rowIndex: number,
  columnIndex: number,
  value: string,
) {
  return {
    updateCells: {
      start: { sheetId: controlId(year), rowIndex, columnIndex },
      rows: [{ values: [{ userEnteredValue: { stringValue: value } }] }],
      fields: "userEnteredValue",
    },
  };
}
async function table(api: Client, year: number) {
  const rows = await api.rows(title(year), "A1:N" + (capacity + 4));
  const start = firstMember(rows);
  if (![1, 2].some((i) => canon(rows[0]?.[i]) === canon(marker(year))))
    throw Error("title");
  if (start === 2 && !["integrante", "nome"].includes(canon(rows[1]?.[1])))
    throw Error("header");
  return rows;
}
async function summaryRows(api: Client, year: number) {
  const data = await api.rows("Análises " + year, "A1:I17");
  const offset = [2, 4].find((i) =>
    months.every((m, j) => canon(data[i + j]?.[0]) === canon(m)),
  );
  if (
    offset === undefined ||
    canon(data[offset + 12]?.[0]) !== canon("ANO · " + year)
  )
    throw Error("formulas");
  return data.slice(offset, offset + 13);
}

export async function prepare(
  api: Client,
  year: number,
  users: User[],
  month: number,
  blocked = new Set<string>(),
) {
  const tabs = await api.tabs();
  if (
    !tabs.some(
      (t) => (t.sheetId ?? 0) === controlId(year) && t.title === title(year),
    )
  ) {
    const blank =
      tabs.length === 1 &&
      (tabs[0].sheetId ?? 0) === 0 &&
      tabs[0].title === "Página1";
    if (
      year === firstYear &&
      (!blank || (await api.rows("Página1", "A1:Z1000")).length)
    )
      throw Error("occupied");
    await api.write(template(year, blank));
  }
  const rows = await table(api, year);
  const start = firstMember(rows);
  const writes: unknown[] = [];
  const newcomers: User[] = [];
  for (const u of users) {
    let row: number;
    try {
      row = position(rows, u);
    } catch {
      blocked.add(key(u));
      continue;
    }
    if (
      row < 0 &&
      rows.some((r, i) => i >= start && canon(r[1]) === canon(u.name))
    ) {
      blocked.add(key(u));
      continue;
    }
    if (row < 0) {
      if (start === 2) {
        // Compact sheets have no empty tail. Grow within the summary ranges.
        if (
          rows.length <= start + 1 ||
          rows.length + newcomers.length >= capacity + start ||
          !/^[a-f0-9]{64}$/.test(rows[rows.length - 1][0])
        )
          blocked.add(key(u));
        else newcomers.push(u);
        continue;
      }
      row = rows.length;
      if (row >= capacity + 4) {
        blocked.add(key(u));
        continue;
      }
      writes.push({
        updateCells: {
          start: { sheetId: controlId(year), rowIndex: row, columnIndex: 0 },
          rows: [memberRow(key(u), u.name, row + 1)],
          fields: "userEnteredValue,userEnteredFormat.numberFormat",
        },
      });
      rows.push([key(u), u.name]);
    }
    if (month && !rows[row][month + 1]) {
      writes.push(cellWrite(year, row, month + 1, due));
      rows[row][month + 1] = due;
    }
  }
  if (newcomers.length) {
    const index = rows.length - 1;
    const sheetId = controlId(year);
    writes.push({
      insertDimension: {
        range: {
          sheetId,
          dimension: "ROWS",
          startIndex: index,
          endIndex: index + newcomers.length,
        },
        inheritFromBefore: true,
      },
    });
    writes.push({
      updateCells: {
        start: { sheetId, rowIndex: index, columnIndex: 0 },
        rows: newcomers.map((u, i) => memberRow(key(u), u.name, index + 1 + i)),
        fields: "userEnteredValue,userEnteredFormat.numberFormat",
      },
    });
    if (month)
      newcomers.forEach((_, i) =>
        writes.push(cellWrite(year, index + i, month + 1, due)),
      );
  }
  await api.write(writes);
  const stats = await summaryRows(api, year);
  if (
    stats.length !== 13 ||
    stats.some(
      (r) => r.length !== 9 || r.slice(1).some((v) => typeof v !== "number"),
    )
  )
    throw Error("formulas");
  // Read back the committed values. A payment or row move can occur while preparing.
  const verified = month ? await table(api, year) : rows;
  for (const u of users) {
    if (blocked.has(key(u))) continue;
    try {
      const row = position(verified, u);
      if (row < 0 || (month && ![due, paid].includes(verified[row][month + 1])))
        blocked.add(key(u));
    } catch {
      blocked.add(key(u));
    }
  }
  return verified;
}

export function financeReason(e: unknown) {
  const m = e instanceof Error ? e.message : "";
  return /^(?:environment|verification|occupied|capacity|header|title|formulas|identity|sharing|locale|roster|network|Sheets \d{3} (?:requests\[\d+\])?)$/.test(
    m,
  )
    ? m
    : "unavailable";
}

export async function financeAlert(p: string, reason: string) {
  await transact((s) => {
    for (const u of Object.values(s.users)) {
      if (
        (u.id === "root" || u.role === "EXECUTIVE") &&
        u.status === "ACTIVE" &&
        !u.trial &&
        !u.detached
      )
        notify(
          s,
          u.id,
          "Contribuição de " +
            label(p) +
            " · execução incompleta (" +
            reason +
            "). Confira a planilha e os registros antes de reenviar.",
          { key: "finance/" + p + "/" + reason },
        );
    }
  });
}

export async function runFinance(
  state: State,
  date = new Date(),
  send = deliver,
  open = connect,
) {
  const p = period(date),
    year = Math.max(firstYear, Number(p.slice(0, 4)));
  const month = p < "2027-01" ? 0 : Number(p.slice(5));
  pix();
  const now = Date.now();
  const users = Object.values(state.users)
    .filter(active)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  if (!users.length) throw Error("roster");
  const deliverable = users.filter(
    (u) =>
      /^[^\s@<>,;:"]+@[^\s@<>,;:"]+$/.test(address(u)) &&
      users.filter((x) => address(x) === address(u)).length === 1,
  ).length;
  const claim = await transact((s) => {
    const f = (s.finance ??= { until: 0, periods: {} });
    if (f.until > now) return false;
    f.until = now + 180000;
    if (month && !f.periods[p])
      f.periods[p] = Object.fromEntries(users.map((u) => [key(u), {}]));
    return true;
  });
  if (!claim) return { busy: true };
  try {
    const ledger = (await readState()).finance!.periods[p];
    const cohort = users.filter((u) => !month || ledger[key(u)]);
    const api = await open(state.meetToken);
    const blocked = new Set<string>();
    const rows = await prepare(api, year, cohort, month, blocked);
    if (blocked.size) console.error("finance:row-conflict", blocked.size);
    let sent = 0,
      failed = 0;
    if (month) {
      const queue = cohort.filter(
        (u) =>
          !blocked.has(key(u)) &&
          !ledger[key(u)].sent &&
          !ledger[key(u)].used &&
          rows[position(rows, u)][month + 1] === due,
      );
      for (let i = 0; i < queue.length && Date.now() - now < 120000; i += 5) {
        const batch = queue.slice(i, i + 5);
        const selected = await transact((s) =>
          batch.filter((u) => {
            const item = s.finance!.periods[p][key(u)];
            if (
              item.sent ||
              item.used ||
              item.claimed ||
              (item.confirming && item.confirming > Date.now()) ||
              !s.users[u.id] ||
              !active(s.users[u.id]) ||
              address(u) !== address(s.users[u.id])
            )
              return false;
            if (
              !/^\S+@[^\s@]+\.[^\s@]+$/.test(address(u)) ||
              users.filter((x) => address(x) === address(u)).length !== 1
            )
              return false;
            item.claimed = now;
            return true;
          }),
        );
        const results = await Promise.all(
          selected.map(async (u) => {
            try {
              const msg = reminder(u, p);
              await send(
                address(u),
                msg.subject,
                msg.body,
                paidButton,
                msg.path,
                "fee-" + p + "-" + key(u).slice(0, 24),
                undefined,
                msg.fee,
              );
              return true;
            } catch (error) {
              const unknown = error instanceof DeliveryUnknown;
              console.error(
                unknown
                  ? "finance:gmail-uncertain"
                  : "finance:delivery-rejected",
              );
              return unknown ? null : false;
            }
          }),
        );
        await transact((s) =>
          selected.forEach((u, j) => {
            const item = s.finance!.periods[p][key(u)];
            if (results[j]) item.sent = true;
            // Uncertain dispatches require reconciliation rather than a duplicate.
            if (results[j] !== null) delete item.claimed;
          }),
        );
        sent += results.filter(Boolean).length;
      }
      failed = queue.length - sent + blocked.size;
    }
    return {
      year,
      month,
      members: cohort.length,
      deliverable,
      sent,
      failed,
      blocked: blocked.size,
    };
  } finally {
    await transact((s) => {
      if (s.finance?.until === now + 180000) s.finance.until = 0;
    });
  }
}

export async function outstanding(
  s: State,
  u: User,
  open = connect,
  through = period(),
) {
  check(active(u) && !u.pending);
  const list = Object.keys(s.finance?.periods || {}).filter(
    (p) => p <= through && s.finance?.periods[p][key(u)],
  );
  if (!list.length) return [];
  const api = await open(s.meetToken);
  const pending: string[] = [];
  for (const year of new Set(list.map((p) => Number(p.slice(0, 4))))) {
    const rows = await table(api, year),
      row = position(rows, u);
    if (row < 0) continue;
    for (const p of list.filter((x) => x.startsWith(String(year))))
      if (rows[row][Number(p.slice(5)) + 1] !== paid) pending.push(p);
  }
  return pending.sort();
}

export async function confirmPayment(
  ref: string,
  viewer?: string,
  open = connect,
) {
  check(/^\d{4}-(0[1-9]|1[0-2])\.[0-9a-f]{64}$/.test(ref));
  const [p, mac] = ref.split(".");
  const now = Date.now();
  const data = await transact((s) => {
    const u = Object.values(s.users).find(
      (x) =>
        active(x) &&
        timingSafeEqual(Buffer.from(mac), Buffer.from(signature(x, p))),
    );
    check(u && (!viewer || viewer === u.id));
    const item = s.finance?.periods[p]?.[key(u)];
    check(item && (item.sent || item.claimed));
    if (item.used) return null;
    if (item.confirming && item.confirming > now)
      throw new Problem("Em processamento.", 409);
    item.confirming = now + 60000;
    return { u, secret: s.meetToken };
  });
  if (!data) return false;
  const { u, secret } = data;
  let ok = false;
  try {
    const api = await open(secret),
      year = Number(p.slice(0, 4)),
      column = Number(p.slice(5)) + 1;
    const rows = await table(api, year),
      row = position(rows, u);
    check(row >= firstMember(rows));
    if (rows[row][column] !== paid)
      await api.write([cellWrite(year, row, column, paid)]);
    ok = true;
    return true;
  } finally {
    await transact((s) => {
      const item = s.finance!.periods[p][key(u)];
      if (item.confirming === now + 60000) {
        delete item.confirming;
        if (ok) item.used = true;
      }
    });
  }
}

// Called only by the authenticated maintenance job, separately from billing.
export async function applyFinanceDesign() {
  const api = await connect((await readState()).meetToken);
  const year = firstYear;
  const before = await table(api, year);
  if (firstMember(before) !== 4) throw Error("header");
  const changes = restyle(year, await api.design());
  await api.write(changes);
  const sheets = (await api.design()).filter((s) =>
    [title(year), "Análises " + year].includes(s.properties.title),
  );
  const verified =
    sheets.length === 2 &&
    sheets.every((s) => {
      const grid = s.properties.gridProperties;
      return (
        !grid.frozenColumnCount && !grid.frozenRowCount && grid.hideGridlines
      );
    });
  const unchanged =
    JSON.stringify(before) === JSON.stringify(await table(api, year));
  const totals = await summaryRows(api, year);
  const valid =
    totals.length === 13 &&
    totals.every(
      (r) => r.length === 9 && r.slice(1).every((v) => typeof v === "number"),
    );
  if (!verified || !unchanged || !valid) throw Error("verification");
  return {
    verified,
    unchanged,
    valid,
    charts: sheets.reduce((n, s) => n + (s.charts?.length ?? 0), 0),
    rules: sheets.reduce((n, s) => n + (s.conditionalFormats?.length ?? 0), 0),
  };
}
