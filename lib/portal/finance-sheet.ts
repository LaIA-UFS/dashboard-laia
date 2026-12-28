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
const purple = "382776",
  navy = "151529",
  blue = "3545CC",
  green = "09795D",
  red = "AD2846";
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
      backgroundColor: rgb("F1F4FF"),
      horizontalAlignment: "CENTER",
      textFormat: { foregroundColor: rgb("1D2350"), bold: true },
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
  for (const [id, name, count, cols, freeze] of [
    [sheetId, title(year), capacity + 4, 16, 2],
    [stats, "Análises " + year, 54, 9, 1],
  ] as const) {
    const properties = {
      sheetId: id,
      title: name,
      gridProperties: {
        rowCount: count,
        columnCount: cols,
        frozenRowCount: 4,
        frozenColumnCount: freeze,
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
    const width = (
      startIndex: number,
      endIndex: number,
      pixelSize: number,
      dimension = "COLUMNS",
    ) =>
      requests.push({
        updateDimensionProperties: {
          range: { sheetId: id, dimension, startIndex, endIndex },
          properties: { pixelSize },
          fields: "pixelSize",
        },
      });
    width(0, cols, 124);
    width(freeze - 1, freeze, id === stats ? 150 : 275);
    width(0, count, 30, "ROWS");
    width(0, 1, 48, "ROWS");
    width(3, 4, 48, "ROWS");
    function line(r: number, values: unknown[], start = 0) {
      requests.push({
        updateCells: {
          start: { sheetId: id, rowIndex: r, columnIndex: start },
          rows: [{ values }],
          fields: "userEnteredValue,userEnteredFormat",
        },
      });
    }
    // Do not merge across the frozen column boundary.
    for (const [i, text] of [
      id === stats ? "Sustentabilidade financeira · " + year : marker(year),
      id === stats
        ? "Valores registrados por declaração ou ajuste manual · R$ 3,50 por contribuição"
        : "Selecione Pago ou Inadimplente · Células vazias não entram no cálculo",
    ].entries()) {
      line(i, [cell(i ? "LaIAMAP" : "LaIA", navy, 13)], freeze - 1);
      requests.push({
        mergeCells: {
          range: range(id, i, i + 1, freeze, cols),
          mergeType: "MERGE_ALL",
        },
      });
      line(i, [cell(text, i ? purple : navy, i ? 10 : 15)], freeze);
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
              firstBandColor: rgb("F5F7FF"),
              secondBandColor: rgb("E9EDFA"),
            },
          },
        },
      });
      for (const [value, bg, fg] of [
        [paid, "CCF5E8", green],
        [due, "FFE0E5", red],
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
                basicChart: {
                  chartType: i ? "LINE" : "COLUMN",
                  legendPosition: i ? "NO_LEGEND" : "BOTTOM_LEGEND",
                  headerCount: 1,
                  domains: [{ domain: data(0) }],
                  series: indices.map((c, j) => ({
                    series: data(c),
                    targetAxis: "LEFT_AXIS",
                    color: rgb(i ? red : j ? green : blue),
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
  return requests;
}
