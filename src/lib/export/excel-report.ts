import ExcelJS from "exceljs";
import type { FinancialReportData, FinancialReportRow } from "../domain/financials";
import { formatDateJp } from "../domain/fiscal";

const FONT_NAME = "Yu Gothic";
const NUM_FORMAT = '#,##0;"△"#,##0;0';

const BORDER_THIN: Partial<ExcelJS.Border> = { style: "thin", color: { argb: "FF666666" } };
const BORDER_MEDIUM_DARK: Partial<ExcelJS.Border> = { style: "medium", color: { argb: "FF1A1A1A" } };

const CELL_BORDER: Partial<ExcelJS.Borders> = {
  top: BORDER_THIN,
  left: BORDER_THIN,
  bottom: BORDER_THIN,
  right: BORDER_THIN,
};

const TOTAL_BORDER: Partial<ExcelJS.Borders> = {
  top: BORDER_MEDIUM_DARK,
  left: BORDER_THIN,
  bottom: BORDER_MEDIUM_DARK,
  right: BORDER_THIN,
};

export async function generateFinancialReportExcel(report: FinancialReportData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Amour Wind Orchestra 会計システム";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("会計報告書", {
    pageSetup: {
      paperSize: 9, // A4
      orientation: "portrait",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.45,
        right: 0.45,
        top: 0.5,
        bottom: 0.5,
        header: 0.25,
        footer: 0.25,
      },
    },
    views: [{ showGridLines: true }],
  });

  // Column widths matching A4 portrait PDF proportions
  sheet.columns = [
    { width: 17 }, // A: 大項目
    { width: 15 }, // B: 小項目
    { width: 14 }, // C: 予算額
    { width: 14 }, // D: 決算額
    { width: 14 }, // E: 差額
    { width: 28 }, // F: 備考
  ];

  // --- Title & Period ---
  let rowIdx = 1;
  const titleText = report.isProvisional ? `${report.title}（暫定）` : report.title;
  sheet.mergeCells(`A${rowIdx}:F${rowIdx}`);
  const titleCell = sheet.getCell(`A${rowIdx}`);
  titleCell.value = titleText;
  titleCell.font = { name: FONT_NAME, size: 15, bold: true, color: { argb: "FF111111" } };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(rowIdx).height = 28;
  for (let c = 1; c <= 6; c++) {
    sheet.getRow(rowIdx).getCell(c).border = { bottom: BORDER_MEDIUM_DARK };
  }

  rowIdx++;
  sheet.mergeCells(`A${rowIdx}:F${rowIdx}`);
  const periodCell = sheet.getCell(`A${rowIdx}`);
  periodCell.value = `報告期間：${formatDateJp(report.startDate)}〜${formatDateJp(report.endDate)}${
    report.isProvisional ? "（暫定集計）" : ""
  }`;
  periodCell.font = { name: FONT_NAME, size: 9.5, color: { argb: "FF444444" } };
  periodCell.alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(rowIdx).height = 20;

  rowIdx += 2; // blank row before table

  const writeSection = (params: {
    sectionTitle: string;
    totalLabel: string;
    rows: FinancialReportRow[];
    budgetTotal: number;
    actualTotal: number;
    varianceTotal: number;
    isIncome: boolean;
    useTwoLevelColumns: boolean;
  }) => {
    // Section Header (monochrome dark gray #333333 with white bold text)
    const headerRow = sheet.getRow(rowIdx);
    headerRow.height = 22;
    sheet.mergeCells(`A${rowIdx}:B${rowIdx}`);
    headerRow.getCell(1).value = params.sectionTitle;
    headerRow.getCell(3).value = "予算額";
    headerRow.getCell(4).value = "決算額";
    headerRow.getCell(5).value = "差額";
    headerRow.getCell(6).value = "備考";

    for (let c = 1; c <= 6; c++) {
      const cell = headerRow.getCell(c);
      cell.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF383838" } };
      cell.border = CELL_BORDER;
      cell.alignment = {
        horizontal: c >= 3 && c <= 5 ? "right" : "left",
        vertical: "middle",
      };
    }
    rowIdx++;

    const dataStartRow = rowIdx;

    // Group consecutive rows with same majorName when minorName exists
    let i = 0;
    while (i < params.rows.length) {
      const r = params.rows[i];
      let groupEnd = i;
      if (params.useTwoLevelColumns && r.minorName) {
        while (
          groupEnd + 1 < params.rows.length &&
          params.rows[groupEnd + 1].majorName === r.majorName &&
          params.rows[groupEnd + 1].minorName !== null
        ) {
          groupEnd++;
        }
      }

      const groupStartExcelRow = rowIdx;
      for (let g = i; g <= groupEnd; g++) {
        const item = params.rows[g];
        const excelRow = sheet.getRow(rowIdx);
        excelRow.height = 19;
        const isZebra = g % 2 === 1;
        const rowFill: ExcelJS.Fill | undefined = isZebra
          ? { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7F7F7" } }
          : undefined;

        if (params.useTwoLevelColumns && item.minorName) {
          if (g === i) {
            excelRow.getCell(1).value = item.majorName;
          }
          excelRow.getCell(2).value = item.minorName;
        } else {
          sheet.mergeCells(`A${rowIdx}:B${rowIdx}`);
          excelRow.getCell(1).value = item.minorName
            ? `${item.majorName}（${item.minorName}）`
            : item.majorName;
        }

        excelRow.getCell(3).value = item.budget;
        excelRow.getCell(4).value = item.actual;
        excelRow.getCell(5).value = {
          formula: params.isIncome ? `D${rowIdx}-C${rowIdx}` : `C${rowIdx}-D${rowIdx}`,
          result: item.variance,
        };
        excelRow.getCell(6).value = item.note || "";

        for (let c = 1; c <= 6; c++) {
          const cell = excelRow.getCell(c);
          cell.font = {
            name: FONT_NAME,
            size: c === 6 ? 8.5 : 9,
            color: { argb: c === 6 ? "FF444444" : "FF111111" },
          };
          cell.border = CELL_BORDER;
          if (rowFill && !(params.useTwoLevelColumns && item.minorName && c === 1)) {
            cell.fill = rowFill;
          }
          if (c >= 3 && c <= 5) {
            cell.numFmt = NUM_FORMAT;
            cell.alignment = { horizontal: "right", vertical: "middle" };
          } else {
            cell.alignment = { horizontal: "left", vertical: "middle", wrapText: c === 6 };
          }
        }
        rowIdx++;
      }

      if (params.useTwoLevelColumns && r.minorName && groupEnd > i) {
        sheet.mergeCells(`A${groupStartExcelRow}:A${rowIdx - 1}`);
        const mergedMajor = sheet.getCell(`A${groupStartExcelRow}`);
        mergedMajor.alignment = { horizontal: "left", vertical: "middle" };
        mergedMajor.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F3F3" } };
      } else if (params.useTwoLevelColumns && r.minorName) {
        sheet.getCell(`A${groupStartExcelRow}`).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF3F3F3" },
        };
      }

      i = groupEnd + 1;
    }

    const dataEndRow = rowIdx - 1;

    // Total Row (monochrome light gray #E8E8E8)
    const totRow = sheet.getRow(rowIdx);
    totRow.height = 22;
    sheet.mergeCells(`A${rowIdx}:B${rowIdx}`);
    totRow.getCell(1).value = params.totalLabel;
    if (dataEndRow >= dataStartRow) {
      totRow.getCell(3).value = {
        formula: `SUM(C${dataStartRow}:C${dataEndRow})`,
        result: params.budgetTotal,
      };
      totRow.getCell(4).value = {
        formula: `SUM(D${dataStartRow}:D${dataEndRow})`,
        result: params.actualTotal,
      };
      totRow.getCell(5).value = {
        formula: params.isIncome ? `D${rowIdx}-C${rowIdx}` : `C${rowIdx}-D${rowIdx}`,
        result: params.varianceTotal,
      };
    } else {
      totRow.getCell(3).value = params.budgetTotal;
      totRow.getCell(4).value = params.actualTotal;
      totRow.getCell(5).value = params.varianceTotal;
    }
    totRow.getCell(6).value = "";

    for (let c = 1; c <= 6; c++) {
      const cell = totRow.getCell(c);
      cell.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: "FF111111" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8E8E8" } };
      cell.border = TOTAL_BORDER;
      if (c >= 3 && c <= 5) {
        cell.numFmt = NUM_FORMAT;
        cell.alignment = { horizontal: "right", vertical: "middle" };
      } else {
        cell.alignment = { horizontal: "left", vertical: "middle" };
      }
    }

    rowIdx += 2; // blank row after section
  };

  // 1. 収入の部
  writeSection({
    sectionTitle: "収入の部（単位：円）",
    totalLabel: "収入合計",
    rows: report.incomeRows,
    budgetTotal: report.incomeBudgetTotal,
    actualTotal: report.incomeActualTotal,
    varianceTotal: report.incomeVarianceTotal,
    isIncome: true,
    useTwoLevelColumns: false,
  });

  // 2. 支出の部
  writeSection({
    sectionTitle: "支出の部（単位：円）",
    totalLabel: "支出合計",
    rows: report.expenseRows,
    budgetTotal: report.expenseBudgetTotal,
    actualTotal: report.expenseActualTotal,
    varianceTotal: report.expenseVarianceTotal,
    isIncome: false,
    useTwoLevelColumns: report.expenseRows.some((r) => r.minorName !== null),
  });

  // 3. 差引残高ボックス（モノクロ）
  sheet.mergeCells(`A${rowIdx}:F${rowIdx}`);
  const carryRow = sheet.getRow(rowIdx);
  carryRow.height = 26;
  const carryCell = carryRow.getCell(1);
  carryCell.value = report.carryoverStatement;
  carryCell.font = { name: FONT_NAME, size: 10.5, bold: true, color: { argb: "FF111111" } };
  carryCell.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
  for (let c = 1; c <= 6; c++) {
    const cell = carryRow.getCell(c);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEBEBEB" } };
    cell.border = {
      top: BORDER_MEDIUM_DARK,
      bottom: BORDER_MEDIUM_DARK,
      left: c === 1 ? BORDER_MEDIUM_DARK : undefined,
      right: c === 6 ? BORDER_MEDIUM_DARK : undefined,
    };
  }
  rowIdx += 2;

  // 4. 署名欄（日付空欄・手書き対応）
  const sig = report.fund.signature_config;
  const treasurerLabel = sig?.treasurerLabel || "会計";
  const auditorTitle = sig?.auditorTitle || "監査の結果、間違いのないことを報告いたします。";
  const auditorLabels = sig?.auditorLabels?.length ? sig.auditorLabels : ["会計補佐", "会計補佐"];

  sheet.mergeCells(`A${rowIdx}:B${rowIdx}`);
  sheet.mergeCells(`C${rowIdx}:D${rowIdx}`);
  sheet.mergeCells(`E${rowIdx}:F${rowIdx}`);
  const sigRow1 = sheet.getRow(rowIdx);
  sigRow1.height = 24;
  sigRow1.getCell(1).value = "上記のとおり、報告いたします。";
  sigRow1.getCell(3).value = "　　　年　　月　　日";
  sigRow1.getCell(5).value = `${treasurerLabel}　＿＿＿＿＿＿＿＿＿＿＿＿`;
  for (const col of [1, 3, 5]) {
    sigRow1.getCell(col).font = { name: FONT_NAME, size: 9.5, color: { argb: "FF111111" } };
    sigRow1.getCell(col).alignment = { horizontal: col === 1 ? "left" : "right", vertical: "middle" };
  }
  rowIdx += 2;

  sheet.mergeCells(`A${rowIdx}:F${rowIdx}`);
  const auditTitleRow = sheet.getRow(rowIdx);
  auditTitleRow.height = 20;
  auditTitleRow.getCell(1).value = auditorTitle;
  auditTitleRow.getCell(1).font = { name: FONT_NAME, size: 9.5, color: { argb: "FF111111" } };
  rowIdx++;

  sheet.mergeCells(`A${rowIdx}:C${rowIdx}`);
  sheet.mergeCells(`D${rowIdx}:F${rowIdx}`);
  const auditSigRow = sheet.getRow(rowIdx);
  auditSigRow.height = 24;
  auditSigRow.getCell(1).value = `${auditorLabels[0] ?? "会計補佐"}　＿＿＿＿＿＿＿＿＿＿＿＿`;
  auditSigRow.getCell(4).value = auditorLabels[1]
    ? `${auditorLabels[1]}　＿＿＿＿＿＿＿＿＿＿＿＿`
    : "";
  auditSigRow.getCell(1).font = { name: FONT_NAME, size: 9.5, color: { argb: "FF111111" } };
  auditSigRow.getCell(4).font = { name: FONT_NAME, size: 9.5, color: { argb: "FF111111" } };

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
