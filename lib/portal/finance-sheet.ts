// The workbook lives in the institutional account. No identifiers or contacts are embedded in the template.
export const months = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];
export const paid = "Pago",
  due = "Inadimplente";
export const firstYear = 2027;
export const title = (year: number) => "Pagamentos " + year;
export const controlId = (year: number) => (year === firstYear ? 0 : year * 10);
export const capacity = 500;
export const marker = (year: number) => "LaIA · Contribuições " + year;
export const col = (month: number) => String.fromCharCode(66 + month);

function rgb(hex: string) {
  const [red, green, blue] = [0, 2, 4].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
  );
  return { red, green, blue };
}
const purple = "603BD5",
  navy = "090915",
  blue = "3041D5",
  green = "70EAC2",
  red = "FF9BAC",
  ink = "F4F4FF",
  lilac = "C1B5FF",
  stripe = ["121225", "1B1B34"],
  font = "Space Grotesk";
const money = { type: "CURRENCY", pattern: '"R$ "0.00' };
const rate = { type: "PERCENT", pattern: "0.0%" };
function cell(value: string, bg = navy, size = 11) {
  return {
    userEnteredValue: { stringValue: value },
    userEnteredFormat: {
      backgroundColor: rgb(bg),
      textFormat: {
        bold: true,
        fontSize: size,
        foregroundColor: rgb("FFFFFF"),
      },
      verticalAlignment: "MIDDLE",
      horizontalAlignment: "CENTER",
      wrapStrategy: "WRAP",
    },
  };
}
function formula(value: string, format?: typeof money) {
  return {
    userEnteredValue: { formulaValue: "=" + value },
    userEnteredFormat: {
      numberFormat: format,
      backgroundColor: rgb(stripe[0]),
      horizontalAlignment: "CENTER",
      textFormat: { foregroundColor: rgb(ink), bold: true },
    },
  };
}
export function memberRow(id: string, name: string, row: number) {
  return {
    values: [
      { userEnteredValue: { stringValue: id } },
      { userEnteredValue: { stringValue: name } },
      ...Array.from({ length: 12 }, () => ({})),
      ...[paid, due].map((x) =>
        formula("COUNTIF(C" + row + ":N" + row + ';"' + x + '")*7/2', money),
      ),
    ],
  };
}

export function template(year: number, initial: boolean) {
  const sheetId = controlId(year),
    stats = year * 10 + 1;
  const requests: unknown[] = [];
  const range = (
    id: number,
    r: number,
    end: number,
    c: number,
    last: number,
  ) => ({
    sheetId: id,
    startRowIndex: r,
    endRowIndex: end,
    startColumnIndex: c,
    endColumnIndex: last,
  });
  for (const [id, name, count, cols, startCol] of [
    [sheetId, title(year), capacity + 4, 16, 2],
    [stats, "Análises " + year, 54, 9, 1],
  ] as const) {
    const properties = {
      sheetId: id,
      title: name,
      gridProperties: {
        rowCount: count,
        columnCount: cols,
        frozenRowCount: 0,
        frozenColumnCount: 0,
        hideGridlines: true,
      },
      tabColor: rgb(id === stats ? purple : blue),
    };
    requests.push(
      initial && id === 0
        ? {
            updateSheetProperties: {
              properties,
              fields: "title,gridProperties,tabColor",
            },
          }
        : { addSheet: { properties } },
    );
    function line(r: number, values: unknown[], start = 0) {
      requests.push({
        updateCells: {
          start: { sheetId: id, rowIndex: r, columnIndex: start },
          rows: [{ values }],
          fields: "userEnteredValue,userEnteredFormat",
        },
      });
    }
    for (const [i, text] of [
      id === stats ? "Sustentabilidade financeira · " + year : marker(year),
      id === stats
        ? "Valores registrados por declaração ou ajuste manual · R$ 3,50 por contribuição"
        : "Selecione Pago ou Inadimplente · Células vazias não entram no cálculo",
    ].entries()) {
      line(i, [cell(i ? "LaIAMAP" : "LaIA", navy, 13)], startCol - 1);
      requests.push({
        mergeCells: {
          range: range(id, i, i + 1, startCol, cols),
          mergeType: "MERGE_ALL",
        },
      });
      line(i, [cell(text, i ? purple : navy, i ? 10 : 15)], startCol);
    }
    if (id === sheetId) {
      line(
        3,
        ["ID", "Integrante", ...months, "Pago (R$)", "Pendente (R$)"].map((t) =>
          cell(t, blue, 10),
        ),
      );
      requests.push({
        updateDimensionProperties: {
          range: { sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: 1 },
          properties: { hiddenByUser: true },
          fields: "hiddenByUser",
        },
      });
      const area = range(id, 4, count, 2, 14);
      requests.push({
        setDataValidation: {
          range: area,
          rule: {
            condition: {
              type: "ONE_OF_LIST",
              values: [paid, due].map((userEnteredValue) => ({
                userEnteredValue,
              })),
            },
            strict: true,
            showCustomUi: true,
          },
        },
      });
      requests.push({
        addBanding: {
          bandedRange: {
            range: range(id, 4, count, 1, 14),
            rowProperties: {
              firstBandColor: rgb(stripe[0]),
              secondBandColor: rgb(stripe[1]),
            },
          },
        },
      });
      for (const [value, bg, fg] of [
        [paid, "0D3938", green],
        [due, "481F36", red],
      ]) {
        requests.push({
          addConditionalFormatRule: {
            index: 0,
            rule: {
              ranges: [area],
              booleanRule: {
                condition: {
                  type: "TEXT_EQ",
                  values: [{ userEnteredValue: value }],
                },
                format: {
                  backgroundColor: rgb(bg),
                  textFormat: { bold: true, foregroundColor: rgb(fg) },
                },
              },
            },
          },
        });
      }
      requests.push({
        addProtectedRange: {
          protectedRange: {
            range: { sheetId },
            description: marker(year),
            unprotectedRanges: [area],
            warningOnly: false,
            editors: { users: ["laia@dcomp.ufs.br"] },
          },
        },
      });
    } else {
      line(
        3,
        [
          "Referência",
          "Pagos",
          "Pendentes",
          "Previsto",
          "Registrado",
          "Em aberto",
          "Inadimplência",
          "Adimplência",
          "Total de cotas",
        ].map((x) => cell(x, blue, 10)),
      );
      for (let i = 0; i <= 12; i++) {
        const r = i + 5,
          m = col(i + 1),
          area = "'" + title(year) + "'!" + m + "5:" + m + (capacity + 4);
        const countStatus = (status: string, c: string) =>
          formula(
            i === 12
              ? "SUM(" + c + "5:" + c + "16)"
              : "COUNTIF(" + area + ';"' + status + '")',
          );
        line(r - 1, [
          cell(months[i] || "ANO · " + year, i === 12 ? navy : purple),
          countStatus(paid, "B"),
          countStatus(due, "C"),
          formula("I" + r + "*7/2", money),
          formula("B" + r + "*7/2", money),
          formula("C" + r + "*7/2", money),
          formula("IFERROR(C" + r + "/I" + r + ";0)", rate),
          formula("IFERROR(B" + r + "/I" + r + ";0)", rate),
          formula("B" + r + "+C" + r),
        ]);
      }
      const data = (c: number) => ({
        sourceRange: { sources: [range(stats, 3, 16, c, c + 1)] },
      });
      for (const [i, label, indices] of [
        [0, "Arrecadação mensal · previsto e registrado (R$)", [3, 4]],
        [1, "Evolução da inadimplência (%)", [6]],
      ] as const) {
        requests.push({
          addChart: {
            chart: {
              spec: {
                title: label,
                fontName: font,
                backgroundColor: rgb("F1F0FF"),
                titleTextFormat: {
                  fontFamily: font,
                  bold: true,
                  fontSize: 15,
                  foregroundColor: rgb("262050"),
                },
                basicChart: {
                  chartType: i ? "LINE" : "COLUMN",
                  legendPosition: i ? "NO_LEGEND" : "BOTTOM_LEGEND",
                  headerCount: 1,
                  domains: [{ domain: data(0) }],
                  series: indices.map((c, j) => ({
                    series: data(c),
                    targetAxis: "LEFT_AXIS",
                    color: rgb(i ? purple : j ? blue : "AC98F8"),
                  })),
                },
              },
              position: {
                overlayPosition: {
                  anchorCell: {
                    sheetId: stats,
                    rowIndex: 18 + 17 * i,
                    columnIndex: 1,
                  },
                  widthPixels: 900,
                  heightPixels: 355,
                },
              },
            },
          },
        });
      }
      requests.push({
        addProtectedRange: {
          protectedRange: {
            range: { sheetId: id },
            description: "Indicadores " + year,
            warningOnly: false,
            editors: { users: ["laia@dcomp.ufs.br"] },
          },
        },
      });
    }
  }
  return [...requests, ...visualRequests(year)];
}

// Styling is independent of the ledger. No value, validation or protection fields.
function visualRequests(year: number) {
  const changes: unknown[] = [];
  const control = controlId(year);
  for (const sheetId of [control, year * 10 + 1]) {
    const payments = sheetId === control,
      end = payments ? 16 : 9,
      start = payments ? 2 : 1,
      height = payments ? capacity + 4 : 54;
    const range = (r: number, to: number, c: number, last: number) => ({
      sheetId,
      startRowIndex: r,
      endRowIndex: to,
      startColumnIndex: c,
      endColumnIndex: last,
    });
    changes.push({
      updateSheetProperties: {
        properties: {
          sheetId,
          gridProperties: {
            frozenRowCount: 0,
            frozenColumnCount: 0,
            hideGridlines: true,
          },
          tabColor: rgb(payments ? blue : purple),
        },
        fields:
          "gridProperties.frozenRowCount,gridProperties.frozenColumnCount,gridProperties.hideGridlines,tabColor",
      },
    });
    function size(
      dimension: string,
      startIndex: number,
      endIndex: number,
      pixelSize: number,
    ) {
      changes.push({
        updateDimensionProperties: {
          range: { sheetId, dimension, startIndex, endIndex },
          properties: { pixelSize },
          fields: "pixelSize",
        },
      });
    }
    size("COLUMNS", start, end, payments ? 136 : 128);
    size("COLUMNS", start - 1, start, payments ? 300 : 162);
    size("ROWS", 0, height, 32);
    size("ROWS", 0, 1, 56);
    size("ROWS", 1, 2, 34);
    size("ROWS", 2, 3, 10);
    size("ROWS", 3, 4, 43);
    function paint(
      r: number,
      to: number,
      c: number,
      last: number,
      bg: string | null,
      fg: string,
      px = 11,
      bold = false,
      align = "CENTER",
    ) {
      const userEnteredFormat = {
        ...(bg ? { backgroundColor: rgb(bg) } : {}),
        textFormat: {
          fontFamily: font,
          fontSize: px,
          bold,
          foregroundColor: rgb(fg),
        },
        verticalAlignment: "MIDDLE",
        horizontalAlignment: align,
        wrapStrategy: "WRAP",
      };
      changes.push({
        repeatCell: {
          range: range(r, to, c, last),
          cell: { userEnteredFormat },
          fields: Object.keys(userEnteredFormat)
            .map((k) => "userEnteredFormat." + k)
            .join(","),
        },
      });
    }
    paint(0, 1, start - 1, start, blue, ink, 23, true);
    paint(1, 2, start - 1, start, "29216A", "DFDAFF", 10, true);
    paint(0, 1, start, end, navy, ink, 18, true, "LEFT");
    paint(1, 2, start, end, navy, lilac, 10, false, "LEFT");
    paint(2, 3, 0, end, navy, ink);
    paint(3, 4, 0, end, blue, ink, 10, true);
    if (payments) {
      paint(3, 4, 14, 16, purple, ink, 10, true);
      paint(4, height, 1, 2, null, ink, 10, true, "LEFT");
      paint(4, height, 2, 14, null, lilac, 10);
      paint(4, height, 14, 15, "122733", green, 11, true);
      paint(4, height, 15, 16, "301A31", red, 11, true);
    } else {
      paint(3, 4, 6, 9, purple, ink, 10, true);
      for (let i = 4; i < 16; i++) {
        const bg = stripe[i % 2];
        paint(i, i + 1, 0, 9, bg, ink);
        paint(i, i + 1, 0, 1, "27234D", ink, 11, true);
        paint(i, i + 1, 4, 5, bg, green, 11, true);
        paint(i, i + 1, 5, 6, bg, red, 11, true);
        paint(i, i + 1, 6, 7, bg, lilac, 11, true);
      }
      paint(16, 17, 0, 9, purple, ink, 12, true);
      size("ROWS", 16, 17, 46);
      paint(17, height, 0, 9, navy, ink);
    }
  }
  return changes;
}

export type SheetInfo = {
  properties: {
    sheetId?: number;
    title: string;
    gridProperties: {
      frozenColumnCount?: number;
      frozenRowCount?: number;
      hideGridlines?: boolean;
    };
  };
  bandedRanges?: {
    bandedRangeId: number;
    range: {
      startRowIndex?: number;
      startColumnIndex?: number;
      endColumnIndex?: number;
    };
  }[];
  conditionalFormats?: {
    booleanRule?: { condition?: { values?: { userEnteredValue: string }[] } };
    ranges?: {
      startRowIndex?: number;
      startColumnIndex?: number;
      endColumnIndex?: number;
    }[];
  }[];
  charts?: {
    chartId: number;
    spec: {
      title?: string;
      basicChart?: {
        series?: { color?: ReturnType<typeof rgb>; colorStyle?: unknown }[];
      };
    };
  }[];
};
export function restyle(year: number, info: SheetInfo[]) {
  const changes = visualRequests(year);
  const payments = info.find(
    (s) =>
      (s.properties.sheetId ?? 0) === controlId(year) &&
      s.properties.title === title(year),
  );
  const stats = info.find(
    (s) =>
      s.properties.sheetId === year * 10 + 1 &&
      s.properties.title === "Análises " + year,
  );
  if (!payments || !stats) throw Error("header");
  for (const band of payments.bandedRanges ?? []) {
    const a = band.range;
    if (
      a.startRowIndex !== 4 ||
      a.startColumnIndex !== 1 ||
      a.endColumnIndex !== 14
    )
      continue;
    changes.push({
      updateBanding: {
        bandedRange: {
          bandedRangeId: band.bandedRangeId,
          rowProperties: {
            firstBandColorStyle: { rgbColor: rgb(stripe[0]) },
            secondBandColorStyle: { rgbColor: rgb(stripe[1]) },
          },
        },
        fields:
          "rowProperties.firstBandColorStyle,rowProperties.secondBandColorStyle",
      },
    });
  }
  payments.conditionalFormats?.forEach((rule, index) => {
    const value = rule.booleanRule?.condition?.values?.[0]?.userEnteredValue;
    const area = rule.ranges?.[0];
    if (
      (value !== paid && value !== due) ||
      area?.startRowIndex !== 4 ||
      area.startColumnIndex !== 2 ||
      area.endColumnIndex !== 14
    )
      return;
    changes.push({
      updateConditionalFormatRule: {
        sheetId: controlId(year),
        index,
        rule: {
          ...rule,
          booleanRule: {
            ...rule.booleanRule,
            format: {
              backgroundColor: rgb(value === paid ? "0D3938" : "481F36"),
              textFormat: {
                bold: true,
                foregroundColor: rgb(value === paid ? green : red),
              },
            },
          },
        },
      },
    });
  });
  for (const chart of stats.charts ?? []) {
    if (
      ![
        "Arrecadação mensal · previsto e registrado (R$)",
        "Evolução da inadimplência (%)",
      ].includes(chart.spec.title ?? "")
    )
      continue;
    const spec = structuredClone(chart.spec);
    const series = spec.basicChart?.series;
    if (!series) continue;
    series.forEach((item, i) => {
      delete item.color;
      item.colorStyle = {
        rgbColor: rgb(series.length === 1 ? purple : i ? blue : "AC98F8"),
      };
    });
    changes.push({
      updateChartSpec: {
        chartId: chart.chartId,
        spec: {
          ...spec,
          fontName: font,
          backgroundColorStyle: { rgbColor: rgb("F1F0FF") },
          titleTextFormat: {
            fontFamily: font,
            fontSize: 15,
            bold: true,
            foregroundColor: rgb("262050"),
          },
        },
      },
    });
  }
  return changes;
}
