export const FISCAL_MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3] as const;

/**
 * 日付文字列 (YYYY-MM-DD) または YYYY-MM から年度（4月始まり）を判定
 */
export function getFiscalYearFromDate(dateStr: string): number {
  const [yStr, mStr] = dateStr.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) {
    throw new Error(`不正な日付形式です: ${dateStr}`);
  }
  return m >= 4 ? y : y - 1;
}

export function getMonthFromDate(dateStr: string): number {
  const [, mStr] = dateStr.split("-");
  const m = Number(mStr);
  if (!Number.isFinite(m) || m < 1 || m > 12) {
    throw new Error(`不正な月です: ${dateStr}`);
  }
  return m;
}

/**
 * 指定年度の12ヶ月分の YYYY-MM 配列を返す（例: 2027 -> ["2027-04", ..., "2028-03"]）
 */
export function getFiscalYearMonths(fiscalYear: number): string[] {
  return FISCAL_MONTHS.map((m) => {
    const calendarYear = m >= 4 ? fiscalYear : fiscalYear + 1;
    return `${calendarYear}-${String(m).padStart(2, "0")}`;
  });
}

export function formatMonthShort(yyyyMm: string): string {
  const [, mStr] = yyyyMm.split("-");
  return `${Number(mStr)}月`;
}

export function formatMonthFull(yyyyMm: string): string {
  const [yStr, mStr] = yyyyMm.split("-");
  return `${yStr}年${Number(mStr)}月`;
}

export function formatDateJp(dateStr: string): string {
  const [yStr, mStr, dStr] = dateStr.split("-");
  if (!yStr || !mStr || !dStr) return dateStr;
  return `${Number(yStr)}年${Number(mStr)}月${Number(dStr)}日`;
}

export function toYearMonth(dateStr: string): string {
  return dateStr.slice(0, 7);
}

export function computeNextMonth(yyyyMm: string): string {
  const [yStr, mStr] = yyyyMm.split("-");
  let y = Number(yStr);
  let m = Number(mStr) + 1;
  if (m === 13) {
    m = 1;
    y += 1;
  }
  return `${y}-${String(m).padStart(2, "0")}`;
}

/**
 * 会計報告書用：マイナスを「△」で表示（例: -1070 -> "△1,070"）
 */
export function formatReportAmount(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded < 0) {
    return `△${Math.abs(rounded).toLocaleString("ja-JP")}`;
  }
  return rounded.toLocaleString("ja-JP");
}

/**
 * 画面表示用通貨フォーマット
 */
export function formatYen(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded < 0) {
    return `-¥${Math.abs(rounded).toLocaleString("ja-JP")}`;
  }
  return `¥${rounded.toLocaleString("ja-JP")}`;
}

export function getTodayIso(): string {
  const now = new Date();
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

export function getDefaultFiscalYear(
  fiscalYears: Array<{ year: number; status?: string }>
): number {
  const currentFy = getFiscalYearFromDate(getTodayIso());
  const exactOpen = fiscalYears.find((fy) => fy.year === currentFy && fy.status !== "closed");
  if (exactOpen) return exactOpen.year;
  const openYears = fiscalYears
    .filter((fy) => fy.status !== "closed")
    .sort((a, b) => a.year - b.year);
  if (openYears.length > 0) return openYears[0].year;
  if (fiscalYears.length > 0) {
    return [...fiscalYears].sort((a, b) => b.year - a.year)[0].year;
  }
  return currentFy;
}
