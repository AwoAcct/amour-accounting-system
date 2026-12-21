import fs from "fs";
import path from "path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { FinancialReportData, FinancialReportRow } from "../domain/financials";
import { formatDateJp, formatReportAmount } from "../domain/fiscal";

let cachedFontBytes: Uint8Array | null = null;

function loadJapaneseFontBytes(): Uint8Array {
  if (cachedFontBytes) return cachedFontBytes;
  const candidates = [
    path.join(process.cwd(), "assets", "fonts", "NotoSansJP-VF.ttf"),
    "C:\\Windows\\Fonts\\NotoSansJP-VF.ttf",
    "C:\\Windows\\Fonts\\yumin.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      cachedFontBytes = new Uint8Array(fs.readFileSync(p));
      return cachedFontBytes;
    }
  }
  throw new Error("日本語フォントファイル（assets/fonts/NotoSansJP-VF.ttf）が見つかりません");
}

const PAGE_W = 595.28; // A4 Portrait width (pt)
const PAGE_H = 841.89; // A4 Portrait height (pt)
const MARGIN_X = 36;
const MARGIN_TOP = 38;
const MARGIN_BOTTOM = 42;
const TABLE_W = PAGE_W - MARGIN_X * 2; // 523.28 pt

const INK_BLACK = rgb(0.08, 0.08, 0.08);
const HEADER_BG = rgb(0.22, 0.22, 0.22); // dark gray header (monochrome)
const HEADER_TEXT = rgb(1, 1, 1);
const TOTAL_BG = rgb(0.91, 0.91, 0.91); // light gray total row
const ZEBRA_BG = rgb(0.97, 0.97, 0.97); // subtle gray zebra
const BORDER_COLOR = rgb(0.45, 0.45, 0.45);
const TEXT_DARK = rgb(0.08, 0.08, 0.08);
const TEXT_MUTED = rgb(0.32, 0.32, 0.32);
const TEXT_NEG = rgb(0.08, 0.08, 0.08); // monochrome negative (△ prefix)

function truncateToWidth(text: string, font: PDFFont, fontSize: number, maxWidth: number): string {
  if (!text) return "";
  if (font.widthOfTextAtSize(text, fontSize) <= maxWidth) return text;
  let result = text;
  while (result.length > 1 && font.widthOfTextAtSize(`${result}…`, fontSize) > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result}…`;
}

function drawRightAligned(
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  rightX: number,
  y: number,
  color = TEXT_DARK
) {
  const w = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: rightX - w, y, size, font, color });
}

function drawCentered(
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  centerX: number,
  y: number,
  color = TEXT_DARK
) {
  const w = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: centerX - w / 2, y, size, font, color });
}

export async function generateFinancialReportPdf(report: FinancialReportData): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  const fontBytes = loadJapaneseFontBytes();
  const font = await pdfDoc.embedFont(fontBytes, { subset: true });

  pdfDoc.setTitle(report.title);
  pdfDoc.setAuthor("Amour Wind Orchestra 会計システム");

  let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN_TOP;

  const ensureSpace = (neededHeight: number) => {
    if (y - neededHeight < MARGIN_BOTTOM) {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN_TOP;
    }
  };

  // --- Title Block ---
  const titleText = report.isProvisional ? `${report.title}（暫定）` : report.title;
  drawCentered(page, titleText, font, 15, PAGE_W / 2, y - 16, INK_BLACK);
  y -= 24;
  page.drawLine({
    start: { x: MARGIN_X, y },
    end: { x: PAGE_W - MARGIN_X, y },
    thickness: 1.5,
    color: INK_BLACK,
  });
  y -= 16;

  const periodText = `報告期間：${formatDateJp(report.startDate)}〜${formatDateJp(report.endDate)}${
    report.isProvisional ? "（暫定集計）" : ""
  }`;
  drawCentered(page, periodText, font, 9, PAGE_W / 2, y, TEXT_MUTED);
  y -= 18;

  // Helper to draw either Income or Expense section table
  const drawSectionTable = (params: {
    sectionTitle: string;
    totalLabel: string;
    rows: FinancialReportRow[];
    budgetTotal: number;
    actualTotal: number;
    varianceTotal: number;
    useTwoLevelColumns: boolean;
  }) => {
    const colMajorW = params.useTwoLevelColumns ? 92 : 168;
    const colMinorW = params.useTwoLevelColumns ? 76 : 0;
    const colBudgetW = 72;
    const colActualW = 72;
    const colDiffW = 72;
    const colNoteW = TABLE_W - (colMajorW + colMinorW + colBudgetW + colActualW + colDiffW);

    const x0 = MARGIN_X;
    const xMinor = x0 + colMajorW;
    const xBudget = xMinor + colMinorW;
    const xActual = xBudget + colBudgetW;
    const xDiff = xActual + colActualW;
    const xNote = xDiff + colDiffW;
    const xEnd = x0 + TABLE_W;

    const headerH = 20;
    const rowH = 16.5;
    const totalH = 19;

    const drawHeader = () => {
      page.drawRectangle({
        x: x0,
        y: y - headerH,
        width: TABLE_W,
        height: headerH,
        color: HEADER_BG,
        borderColor: HEADER_BG,
        borderWidth: 0.75,
      });

      const textY = y - headerH + 6;
      page.drawText(params.sectionTitle, {
        x: x0 + 5,
        y: textY,
        size: 8.5,
        font,
        color: HEADER_TEXT,
      });
      drawRightAligned(page, "予算額", font, 8.5, xActual - 5, textY, HEADER_TEXT);
      drawRightAligned(page, "決算額", font, 8.5, xDiff - 5, textY, HEADER_TEXT);
      drawRightAligned(page, "差額", font, 8.5, xNote - 5, textY, HEADER_TEXT);
      page.drawText("備考", { x: xNote + 5, y: textY, size: 8.5, font, color: HEADER_TEXT });

      // Header column dividers
      for (const vx of [xBudget, xActual, xDiff, xNote]) {
        page.drawLine({
          start: { x: vx, y },
          end: { x: vx, y: y - headerH },
          thickness: 0.5,
          color: rgb(0.6, 0.6, 0.6),
        });
      }
      y -= headerH;
    };

    ensureSpace(headerH + rowH * 2);
    drawHeader();

    // Group consecutive rows with same majorName for clean visual hierarchy
    let idx = 0;
    while (idx < params.rows.length) {
      const row = params.rows[idx];
      // Count consecutive rows sharing majorName when minorName is present
      let groupEnd = idx;
      if (params.useTwoLevelColumns && row.minorName) {
        while (
          groupEnd + 1 < params.rows.length &&
          params.rows[groupEnd + 1].majorName === row.majorName &&
          params.rows[groupEnd + 1].minorName !== null
        ) {
          groupEnd++;
        }
      }
      const groupLen = groupEnd - idx + 1;
      const groupH = groupLen * rowH;

      // Page break before group if needed
      if (y - groupH < MARGIN_BOTTOM + 24) {
        page = pdfDoc.addPage([PAGE_W, PAGE_H]);
        y = PAGE_H - MARGIN_TOP;
        drawHeader();
      }

      const groupTopY = y;
      const groupBottomY = y - groupH;

      // Draw each sub-row
      for (let g = idx; g <= groupEnd; g++) {
        const r = params.rows[g];
        const rowTopY = y;
        const rowBottomY = y - rowH;

        if (g % 2 === 1) {
          page.drawRectangle({
            x: params.useTwoLevelColumns && r.minorName ? xMinor : x0,
            y: rowBottomY,
            width: params.useTwoLevelColumns && r.minorName ? TABLE_W - colMajorW : TABLE_W,
            height: rowH,
            color: ZEBRA_BG,
          });
        }

        const textY = rowBottomY + 4.8;

        if (params.useTwoLevelColumns) {
          if (r.minorName) {
            // Minor name in 2nd column
            page.drawText(truncateToWidth(r.minorName, font, 8, colMinorW - 8), {
              x: xMinor + 4,
              y: textY,
              size: 8,
              font,
              color: TEXT_DARK,
            });
          } else {
            // Spans major + minor columns
            page.drawText(truncateToWidth(r.majorName, font, 8.2, colMajorW + colMinorW - 8), {
              x: x0 + 5,
              y: textY,
              size: 8.2,
              font,
              color: TEXT_DARK,
            });
          }
        } else {
          const label = r.minorName ? `${r.majorName}（${r.minorName}）` : r.majorName;
          page.drawText(truncateToWidth(label, font, 8.2, colMajorW - 8), {
            x: x0 + 5,
            y: textY,
            size: 8.2,
            font,
            color: TEXT_DARK,
          });
        }

        drawRightAligned(page, formatReportAmount(r.budget), font, 8.2, xActual - 5, textY, TEXT_DARK);
        drawRightAligned(page, formatReportAmount(r.actual), font, 8.2, xDiff - 5, textY, TEXT_DARK);
        drawRightAligned(
          page,
          formatReportAmount(r.variance),
          font,
          8.2,
          xNote - 5,
          textY,
          r.variance < 0 ? TEXT_NEG : TEXT_DARK
        );
        if (r.note) {
          page.drawText(truncateToWidth(r.note, font, 7.5, colNoteW - 8), {
            x: xNote + 4,
            y: textY,
            size: 7.5,
            font,
            color: TEXT_MUTED,
          });
        }

        // Row bottom divider (for grouped major cell, only start line from xMinor unless last row of group)
        const lineStartX = params.useTwoLevelColumns && r.minorName && g < groupEnd ? xMinor : x0;
        page.drawLine({
          start: { x: lineStartX, y: rowBottomY },
          end: { x: xEnd, y: rowBottomY },
          thickness: 0.45,
          color: BORDER_COLOR,
        });

        // Vertical lines for this row
        const verticals =
          params.useTwoLevelColumns && r.minorName
            ? [x0, xMinor, xBudget, xActual, xDiff, xNote, xEnd]
            : [x0, xBudget, xActual, xDiff, xNote, xEnd];
        for (const vx of verticals) {
          page.drawLine({
            start: { x: vx, y: rowTopY },
            end: { x: vx, y: rowBottomY },
            thickness: 0.5,
            color: BORDER_COLOR,
          });
        }

        y -= rowH;
      }

      // Draw merged Major Label vertically centered inside group box
      if (params.useTwoLevelColumns && row.minorName) {
        const centerY = (groupTopY + groupBottomY) / 2 - 3;
        page.drawText(truncateToWidth(row.majorName, font, 8.2, colMajorW - 8), {
          x: x0 + 5,
          y: centerY,
          size: 8.2,
          font,
          color: TEXT_DARK,
        });
      }

      idx = groupEnd + 1;
    }

    // Total Row
    ensureSpace(totalH + 8);
    page.drawRectangle({
      x: x0,
      y: y - totalH,
      width: TABLE_W,
      height: totalH,
      color: TOTAL_BG,
      borderColor: INK_BLACK,
      borderWidth: 0.75,
    });
    const totY = y - totalH + 5.5;
    page.drawText(params.totalLabel, { x: x0 + 5, y: totY, size: 8.8, font, color: INK_BLACK });
    drawRightAligned(page, formatReportAmount(params.budgetTotal), font, 8.8, xActual - 5, totY, INK_BLACK);
    drawRightAligned(page, formatReportAmount(params.actualTotal), font, 8.8, xDiff - 5, totY, INK_BLACK);
    drawRightAligned(
      page,
      formatReportAmount(params.varianceTotal),
      font,
      8.8,
      xNote - 5,
      totY,
      params.varianceTotal < 0 ? TEXT_NEG : INK_BLACK
    );

    for (const vx of [xBudget, xActual, xDiff, xNote]) {
      page.drawLine({
        start: { x: vx, y },
        end: { x: vx, y: y - totalH },
        thickness: 0.5,
        color: BORDER_COLOR,
      });
    }
    y -= totalH + 12;
  };

  // 1. 収入の部
  drawSectionTable({
    sectionTitle: "収入の部（単位：円）",
    totalLabel: "収入合計",
    rows: report.incomeRows,
    budgetTotal: report.incomeBudgetTotal,
    actualTotal: report.incomeActualTotal,
    varianceTotal: report.incomeVarianceTotal,
    useTwoLevelColumns: false,
  });

  // 2. 支出の部
  drawSectionTable({
    sectionTitle: "支出の部（単位：円）",
    totalLabel: "支出合計",
    rows: report.expenseRows,
    budgetTotal: report.expenseBudgetTotal,
    actualTotal: report.expenseActualTotal,
    varianceTotal: report.expenseVarianceTotal,
    useTwoLevelColumns: report.expenseRows.some((r) => r.minorName !== null),
  });

  // 3. 差引残高 & 署名欄（9.1体裁）
  ensureSpace(95);
  y -= 4;

  // Carryover statement box
  page.drawRectangle({
    x: MARGIN_X,
    y: y - 24,
    width: TABLE_W,
    height: 24,
    color: TOTAL_BG,
    borderColor: INK_BLACK,
    borderWidth: 0.75,
  });
  page.drawText(report.carryoverStatement, {
    x: MARGIN_X + 10,
    y: y - 16,
    size: 9.8,
    font,
    color: INK_BLACK,
  });
  y -= 40;

  const sig = report.fund.signature_config;
  const treasurerLabel = sig?.treasurerLabel || "会計";
  const auditorTitle = sig?.auditorTitle || "監査の結果、間違いのないことを報告いたします。";
  const auditorLabels = sig?.auditorLabels?.length ? sig.auditorLabels : ["会計補佐", "会計補佐"];

  // Report signature line (date left blank for handwriting per 9.1)
  page.drawText("上記のとおり、報告いたします。", { x: MARGIN_X, y, size: 9, font, color: TEXT_DARK });
  page.drawText("年　　月　　日", { x: MARGIN_X + 185, y, size: 9, font, color: TEXT_DARK });
  page.drawText(`${treasurerLabel}`, { x: MARGIN_X + 295, y, size: 9, font, color: TEXT_DARK });
  page.drawLine({
    start: { x: MARGIN_X + 335, y: y - 2 },
    end: { x: PAGE_W - MARGIN_X, y: y - 2 },
    thickness: 0.6,
    color: TEXT_DARK,
  });
  y -= 24;

  // Audit signature lines
  page.drawText(auditorTitle, { x: MARGIN_X, y, size: 9, font, color: TEXT_DARK });
  y -= 22;

  const colSpan = TABLE_W / Math.max(auditorLabels.length, 2);
  auditorLabels.forEach((label, i) => {
    const startX = MARGIN_X + i * colSpan;
    page.drawText(label, { x: startX, y, size: 9, font, color: TEXT_DARK });
    page.drawLine({
      start: { x: startX + 52, y: y - 2 },
      end: { x: startX + colSpan - 24, y: y - 2 },
      thickness: 0.6,
      color: TEXT_DARK,
    });
  });

  // Footer page numbers
  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    const footerText = `${report.title}  -  ${idx + 1} / ${pages.length}`;
    drawCentered(p, footerText, font, 7.5, PAGE_W / 2, 18, TEXT_MUTED);
  });

  return pdfDoc.save();
}
