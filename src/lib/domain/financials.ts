import type {
  Budget,
  Category,
  FiscalYear,
  Fund,
  FundCarryover,
  ReportNote,
  Transaction,
} from "../types";
import { FISCAL_MONTHS, getFiscalYearMonths } from "./fiscal";

export interface FundBalanceItem {
  fundId: string;
  code: string;
  name: string;
  carryover: number;
  income: number;
  expense: number;
  balance: number;
}

export interface BalancesSummary {
  fiscalYear: number;
  funds: FundBalanceItem[];
  combinedBalance: number;
}

export function computeFundBalancesForYear(params: {
  fiscalYear: number;
  funds: Fund[];
  carryovers: FundCarryover[];
  transactions: Transaction[];
}): BalancesSummary {
  const activeTxs = params.transactions.filter(
    (t) => !t.cancelled_at && t.fiscal_year === params.fiscalYear
  );

  const fundBalances: FundBalanceItem[] = params.funds
    .filter((f) => f.is_active)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((fund) => {
      const carryover = fund.has_carryover
        ? params.carryovers.find((c) => c.fiscal_year === params.fiscalYear && c.fund_id === fund.id)?.amount ?? 0
        : 0;
      const fundTxs = activeTxs.filter((t) => t.fund_id === fund.id);
      const income = fundTxs.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0);
      const expense = fundTxs.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0);
      return {
        fundId: fund.id,
        code: fund.code,
        name: fund.name,
        carryover,
        income,
        expense,
        balance: carryover + income - expense,
      };
    });

  const combinedBalance = fundBalances.reduce((s, f) => s + f.balance, 0);
  return {
    fiscalYear: params.fiscalYear,
    funds: fundBalances,
    combinedBalance,
  };
}

export interface CategorySheetRow {
  categoryId: string;
  fundId: string;
  fundName: string;
  type: "income" | "expense";
  majorName: string;
  minorName: string | null;
  parentId: string | null;
  systemKey: string | null;
  isCarryoverRow: boolean;
  budget: number;
  monthly: Record<number, number>; // month 1..12 -> amount
  actualTotal: number;
  variance: number; // income: actual - budget, expense: budget - actual
  executionRate: number | null; // %
}

export interface IncomeExpenseSheet {
  fiscalYear: number;
  fundFilter: string; // fundId or "all"
  months: number[]; // [4..12, 1..3]
  carryoverTotal: number;
  incomeRows: CategorySheetRow[];
  expenseRows: CategorySheetRow[];
  incomeBudgetTotal: number;
  incomeMonthlyTotals: Record<number, number>;
  incomeActualTotal: number; // includes carryover
  incomeVarianceTotal: number;
  expenseBudgetTotal: number;
  expenseMonthlyTotals: Record<number, number>;
  expenseActualTotal: number;
  expenseVarianceTotal: number;
  monthlyNet: Record<number, number>;
  monthlyCumulativeBalance: Record<number, number>;
  endingBalance: number;
}

/**
 * 2階層カテゴリのリーフ行リストを作成（子がある親は子を出力、子がない親は親自身を出力）
 */
export function buildLeafCategories(
  categories: Category[],
  fundMap: Map<string, Fund>,
  type: "income" | "expense",
  fundFilter: string
): Array<{ cat: Category; majorName: string; minorName: string | null; fundName: string }> {
  const filtered = categories
    .filter((c) => c.type === type && (fundFilter === "all" || c.fund_id === fundFilter))
    .sort((a, b) => {
      const fundOrderA = fundMap.get(a.fund_id)?.sort_order ?? 999;
      const fundOrderB = fundMap.get(b.fund_id)?.sort_order ?? 999;
      if (fundOrderA !== fundOrderB) return fundOrderA - fundOrderB;
      if (a.fund_id !== b.fund_id) return a.fund_id.localeCompare(b.fund_id);
      return a.sort_order - b.sort_order;
    });

  const parents = filtered.filter((c) => !c.parent_id);
  const childrenByParent = new Map<string, Category[]>();
  for (const c of filtered) {
    if (c.parent_id) {
      const list = childrenByParent.get(c.parent_id) ?? [];
      list.push(c);
      childrenByParent.set(c.parent_id, list);
    }
  }

  const rows: Array<{ cat: Category; majorName: string; minorName: string | null; fundName: string }> = [];
  for (const p of parents) {
    const fundName = fundMap.get(p.fund_id)?.name ?? "";
    const children = childrenByParent.get(p.id) ?? [];
    if (children.length > 0) {
      for (const ch of children) {
        if (!ch.is_active) continue;
        rows.push({ cat: ch, majorName: p.name, minorName: ch.name, fundName });
      }
    } else {
      if (!p.is_active) continue;
      rows.push({ cat: p, majorName: p.name, minorName: null, fundName });
    }
  }
  return rows;
}

export function buildIncomeExpenseSheet(params: {
  fiscalYear: number;
  fundFilter: string; // fundId or "all"
  funds: Fund[];
  carryovers: FundCarryover[];
  categories: Category[];
  budgets: Budget[];
  transactions: Transaction[];
}): IncomeExpenseSheet {
  const fundMap = new Map(params.funds.map((f) => [f.id, f]));
  const activeTxs = params.transactions.filter(
    (t) =>
      !t.cancelled_at &&
      t.fiscal_year === params.fiscalYear &&
      (params.fundFilter === "all" || t.fund_id === params.fundFilter)
  );
  const budgetMap = new Map<string, number>();
  for (const b of params.budgets) {
    if (b.fiscal_year === params.fiscalYear) {
      budgetMap.set(b.category_id, b.amount);
    }
  }

  const targetFunds =
    params.fundFilter === "all"
      ? params.funds.filter((f) => f.is_active)
      : params.funds.filter((f) => f.id === params.fundFilter);

  const carryoverByFund = new Map<string, number>();
  let carryoverTotal = 0;
  for (const fund of targetFunds) {
    if (!fund.has_carryover) continue;
    const amt =
      params.carryovers.find((c) => c.fiscal_year === params.fiscalYear && c.fund_id === fund.id)?.amount ?? 0;
    carryoverByFund.set(fund.id, amt);
    carryoverTotal += amt;
  }

  const makeRow = (item: {
    cat: Category;
    majorName: string;
    minorName: string | null;
    fundName: string;
  }): CategorySheetRow => {
    const monthly: Record<number, number> = {};
    for (const m of FISCAL_MONTHS) monthly[m] = 0;

    const isCarryoverRow = item.cat.system_key === "carryover";
    let actualTotal = 0;

    if (isCarryoverRow) {
      actualTotal = carryoverByFund.get(item.cat.fund_id) ?? 0;
    } else {
      for (const tx of activeTxs) {
        if (tx.category_id === item.cat.id) {
          monthly[tx.month] = (monthly[tx.month] ?? 0) + tx.amount;
          actualTotal += tx.amount;
        }
      }
    }

    const budget = isCarryoverRow
      ? budgetMap.get(item.cat.id) ?? actualTotal
      : budgetMap.get(item.cat.id) ?? 0;

    // 9.1 差額の計算: 収入は「決算額 − 予算額」、支出は「予算額 − 決算額」
    const variance = item.cat.type === "income" ? actualTotal - budget : budget - actualTotal;
    const executionRate = budget > 0 ? Math.round((actualTotal / budget) * 1000) / 10 : null;

    return {
      categoryId: item.cat.id,
      fundId: item.cat.fund_id,
      fundName: item.fundName,
      type: item.cat.type,
      majorName: item.majorName,
      minorName: item.minorName,
      parentId: item.cat.parent_id ?? null,
      systemKey: item.cat.system_key ?? null,
      isCarryoverRow,
      budget,
      monthly,
      actualTotal,
      variance,
      executionRate,
    };
  };

  const incomeLeaves = buildLeafCategories(params.categories, fundMap, "income", params.fundFilter);
  const expenseLeaves = buildLeafCategories(params.categories, fundMap, "expense", params.fundFilter);

  const incomeRows = incomeLeaves.map(makeRow);
  const expenseRows = expenseLeaves.map(makeRow);

  const incomeMonthlyTotals: Record<number, number> = {};
  const expenseMonthlyTotals: Record<number, number> = {};
  const monthlyNet: Record<number, number> = {};
  const monthlyCumulativeBalance: Record<number, number> = {};

  let runningBalance = carryoverTotal;
  for (const m of FISCAL_MONTHS) {
    const incM = incomeRows.reduce((s, r) => s + (r.monthly[m] ?? 0), 0);
    const expM = expenseRows.reduce((s, r) => s + (r.monthly[m] ?? 0), 0);
    incomeMonthlyTotals[m] = incM;
    expenseMonthlyTotals[m] = expM;
    monthlyNet[m] = incM - expM;
    runningBalance += incM - expM;
    monthlyCumulativeBalance[m] = runningBalance;
  }

  const incomeBudgetTotal = incomeRows.reduce((s, r) => s + r.budget, 0);
  const incomeActualTotal = incomeRows.reduce((s, r) => s + r.actualTotal, 0);
  const incomeVarianceTotal = incomeActualTotal - incomeBudgetTotal;

  const expenseBudgetTotal = expenseRows.reduce((s, r) => s + r.budget, 0);
  const expenseActualTotal = expenseRows.reduce((s, r) => s + r.actualTotal, 0);
  const expenseVarianceTotal = expenseBudgetTotal - expenseActualTotal;

  // In case there is carryover without a carryover category row (e.g., custom fund with has_carryover)
  const hasCarryoverRow = incomeRows.some((r) => r.isCarryoverRow);
  const totalIncomeWithCarryover = hasCarryoverRow ? incomeActualTotal : incomeActualTotal + carryoverTotal;

  return {
    fiscalYear: params.fiscalYear,
    fundFilter: params.fundFilter,
    months: [...FISCAL_MONTHS],
    carryoverTotal,
    incomeRows,
    expenseRows,
    incomeBudgetTotal,
    incomeMonthlyTotals,
    incomeActualTotal: totalIncomeWithCarryover,
    incomeVarianceTotal,
    expenseBudgetTotal,
    expenseMonthlyTotals,
    expenseActualTotal,
    expenseVarianceTotal,
    monthlyNet,
    monthlyCumulativeBalance,
    endingBalance: totalIncomeWithCarryover - expenseActualTotal,
  };
}

export interface MonthlyComparisonPoint {
  month: number;
  label: string;
  yyyyMm: string;
  income: number;
  expense: number;
  net: number;
  cumulativeBalance: number;
  prevYearIncome: number;
  prevYearExpense: number;
  prevYearNet: number;
}

export function buildMonthlyComparison(params: {
  fiscalYear: number;
  fundFilter: string;
  funds: Fund[];
  carryovers: FundCarryover[];
  categories: Category[];
  budgets: Budget[];
  transactions: Transaction[];
  selectedMonth: number;
}) {
  const current = buildIncomeExpenseSheet(params);
  const previous = buildIncomeExpenseSheet({
    ...params,
    fiscalYear: params.fiscalYear - 1,
  });

  const fyMonths = getFiscalYearMonths(params.fiscalYear);
  const series: MonthlyComparisonPoint[] = FISCAL_MONTHS.map((m, idx) => ({
    month: m,
    label: `${m}月`,
    yyyyMm: fyMonths[idx],
    income: current.incomeMonthlyTotals[m] ?? 0,
    expense: current.expenseMonthlyTotals[m] ?? 0,
    net: current.monthlyNet[m] ?? 0,
    cumulativeBalance: current.monthlyCumulativeBalance[m] ?? 0,
    prevYearIncome: previous.incomeMonthlyTotals[m] ?? 0,
    prevYearExpense: previous.expenseMonthlyTotals[m] ?? 0,
    prevYearNet: previous.monthlyNet[m] ?? 0,
  }));

  const selIdx = FISCAL_MONTHS.indexOf(params.selectedMonth as (typeof FISCAL_MONTHS)[number]);
  const prevMonth = selIdx > 0 ? FISCAL_MONTHS[selIdx - 1] : null;

  const categoryDeltas = [...current.incomeRows, ...current.expenseRows]
    .filter((r) => !r.isCarryoverRow)
    .map((row) => {
      const prevRow = [...previous.incomeRows, ...previous.expenseRows].find(
        (pr) => pr.categoryId === row.categoryId
      );
      const currentVal = row.monthly[params.selectedMonth] ?? 0;
      const prevMonthVal = prevMonth ? row.monthly[prevMonth] ?? 0 : 0;
      const prevYearVal = prevRow ? prevRow.monthly[params.selectedMonth] ?? 0 : 0;
      return {
        categoryId: row.categoryId,
        type: row.type,
        label: row.minorName ? `${row.majorName} / ${row.minorName}` : row.majorName,
        currentVal,
        prevMonthVal,
        momDiff: currentVal - prevMonthVal,
        prevYearVal,
        yoyDiff: currentVal - prevYearVal,
      };
    })
    .filter((d) => d.currentVal !== 0 || d.prevMonthVal !== 0 || d.prevYearVal !== 0);

  return {
    selectedMonth: params.selectedMonth,
    prevMonth,
    series,
    summary: {
      currentIncome: current.incomeMonthlyTotals[params.selectedMonth] ?? 0,
      prevMonthIncome: prevMonth ? current.incomeMonthlyTotals[prevMonth] ?? 0 : 0,
      prevYearIncome: previous.incomeMonthlyTotals[params.selectedMonth] ?? 0,
      currentExpense: current.expenseMonthlyTotals[params.selectedMonth] ?? 0,
      prevMonthExpense: prevMonth ? current.expenseMonthlyTotals[prevMonth] ?? 0 : 0,
      prevYearExpense: previous.expenseMonthlyTotals[params.selectedMonth] ?? 0,
    },
    categoryDeltas,
  };
}

export function buildYearlyComparison(params: {
  fiscalYears: FiscalYear[];
  baseYear: number;
  compareYear: number;
  fundFilter: string;
  funds: Fund[];
  carryovers: FundCarryover[];
  categories: Category[];
  budgets: Budget[];
  transactions: Transaction[];
}) {
  const sortedYears = [...params.fiscalYears].sort((a, b) => a.year - b.year);
  const yearlyTotals = sortedYears.map((fy) => {
    const sheet = buildIncomeExpenseSheet({
      fiscalYear: fy.year,
      fundFilter: params.fundFilter,
      funds: params.funds,
      carryovers: params.carryovers,
      categories: params.categories,
      budgets: params.budgets,
      transactions: params.transactions,
    });
    return {
      year: fy.year,
      label: `${fy.year}年度`,
      income: sheet.incomeActualTotal,
      expense: sheet.expenseActualTotal,
      carryover: sheet.carryoverTotal,
      endingBalance: sheet.endingBalance,
    };
  });

  const baseSheet = buildIncomeExpenseSheet({
    fiscalYear: params.baseYear,
    fundFilter: params.fundFilter,
    funds: params.funds,
    carryovers: params.carryovers,
    categories: params.categories,
    budgets: params.budgets,
    transactions: params.transactions,
  });
  const compareSheet = buildIncomeExpenseSheet({
    fiscalYear: params.compareYear,
    fundFilter: params.fundFilter,
    funds: params.funds,
    carryovers: params.carryovers,
    categories: params.categories,
    budgets: params.budgets,
    transactions: params.transactions,
  });

  const combineRows = (baseRows: CategorySheetRow[], compareRows: CategorySheetRow[]) =>
    baseRows.map((row) => {
      const comp = compareRows.find((c) => c.categoryId === row.categoryId);
      const baseVal = row.actualTotal;
      const compVal = comp?.actualTotal ?? 0;
      const diff = baseVal - compVal;
      const rate = compVal !== 0 ? Math.round((diff / compVal) * 1000) / 10 : null;
      return {
        categoryId: row.categoryId,
        type: row.type,
        majorName: row.majorName,
        minorName: row.minorName,
        baseAmount: baseVal,
        compareAmount: compVal,
        diff,
        rate,
      };
    });

  return {
    baseYear: params.baseYear,
    compareYear: params.compareYear,
    yearlyTotals,
    incomeComparison: combineRows(baseSheet.incomeRows, compareSheet.incomeRows),
    expenseComparison: combineRows(baseSheet.expenseRows, compareSheet.expenseRows),
  };
}

export interface FinancialReportRow {
  categoryId: string;
  majorName: string;
  minorName: string | null;
  budget: number;
  actual: number;
  variance: number;
  note: string;
  suggestedNotes: string[];
  isCarryoverRow: boolean;
}

export interface FinancialReportData {
  fiscalYear: number;
  fund: Fund;
  title: string;
  startDate: string;
  endDate: string;
  isProvisional: boolean;
  incomeRows: FinancialReportRow[];
  expenseRows: FinancialReportRow[];
  incomeBudgetTotal: number;
  incomeActualTotal: number;
  incomeVarianceTotal: number;
  expenseBudgetTotal: number;
  expenseActualTotal: number;
  expenseVarianceTotal: number;
  endingBalance: number;
  carryoverStatement: string;
}

export function buildFinancialReportData(params: {
  fiscalYear: number;
  fiscalYearObj: FiscalYear;
  fund: Fund;
  startDate?: string;
  endDate?: string;
  carryovers: FundCarryover[];
  categories: Category[];
  budgets: Budget[];
  transactions: Transaction[];
  reportNotes: ReportNote[];
}): FinancialReportData {
  const startDate = params.startDate || params.fiscalYearObj.start_date;
  const endDate = params.endDate || params.fiscalYearObj.end_date;
  const isProvisional =
    endDate < params.fiscalYearObj.end_date && params.fiscalYearObj.status !== "closed";

  const fundMap = new Map([[params.fund.id, params.fund]]);
  const filteredTxs = params.transactions.filter(
    (t) =>
      !t.cancelled_at &&
      t.fund_id === params.fund.id &&
      t.transaction_date >= startDate &&
      t.transaction_date <= endDate
  );

  const budgetMap = new Map<string, number>();
  for (const b of params.budgets) {
    if (b.fiscal_year === params.fiscalYear) {
      budgetMap.set(b.category_id, b.amount);
    }
  }

  const noteMap = new Map<string, string>();
  for (const rn of params.reportNotes) {
    if (rn.fiscal_year === params.fiscalYear && rn.fund_id === params.fund.id) {
      noteMap.set(rn.category_id, rn.note);
    }
  }

  const carryoverAmount = params.fund.has_carryover
    ? params.carryovers.find((c) => c.fiscal_year === params.fiscalYear && c.fund_id === params.fund.id)?.amount ?? 0
    : 0;

  const makeReportRow = (item: {
    cat: Category;
    majorName: string;
    minorName: string | null;
  }): FinancialReportRow => {
    const isCarryoverRow = item.cat.system_key === "carryover";
    const catTxs = filteredTxs.filter((t) => t.category_id === item.cat.id);
    const actual = isCarryoverRow
      ? carryoverAmount
      : catTxs.reduce((s, t) => s + t.amount, 0);

    const budget = isCarryoverRow
      ? budgetMap.get(item.cat.id) ?? carryoverAmount
      : budgetMap.get(item.cat.id) ?? 0;

    const variance = item.cat.type === "income" ? actual - budget : budget - actual;

    // 取引の備考欄から重複なしの候補を抽出（9.1）
    const suggestedSet = new Set<string>();
    for (const tx of catTxs) {
      const m = tx.memo.trim();
      if (m) suggestedSet.add(m);
    }

    return {
      categoryId: item.cat.id,
      majorName: item.majorName,
      minorName: item.minorName,
      budget,
      actual,
      variance,
      note: noteMap.get(item.cat.id) ?? "",
      suggestedNotes: Array.from(suggestedSet).slice(0, 8),
      isCarryoverRow,
    };
  };

  const incomeLeaves = buildLeafCategories(params.categories, fundMap, "income", params.fund.id);
  const expenseLeaves = buildLeafCategories(params.categories, fundMap, "expense", params.fund.id);

  // HoGなど前年度繰越金なしの場合は繰越行を含めない
  const incomeRows = incomeLeaves
    .filter((l) => params.fund.has_carryover || l.cat.system_key !== "carryover")
    .map(makeReportRow);
  const expenseRows = expenseLeaves.map(makeReportRow);

  const incomeBudgetTotal = incomeRows.reduce((s, r) => s + r.budget, 0);
  const incomeActualTotal = incomeRows.reduce((s, r) => s + r.actual, 0);
  const incomeVarianceTotal = incomeActualTotal - incomeBudgetTotal;

  const expenseBudgetTotal = expenseRows.reduce((s, r) => s + r.budget, 0);
  const expenseActualTotal = expenseRows.reduce((s, r) => s + r.actual, 0);
  const expenseVarianceTotal = expenseBudgetTotal - expenseActualTotal;

  const endingBalance = incomeActualTotal - expenseActualTotal;

  const title = params.fund.report_title_template
    .replace("{year}", String(params.fiscalYear))
    .replace("{fund}", params.fund.name);

  const carryoverStatement = params.fund.carryover_text_template
    .replace("{amount}", endingBalance.toLocaleString("ja-JP"))
    .replace("{next_year}", String(params.fiscalYear + 1))
    .replace("{year}", String(params.fiscalYear));

  return {
    fiscalYear: params.fiscalYear,
    fund: params.fund,
    title,
    startDate,
    endDate,
    isProvisional,
    incomeRows,
    expenseRows,
    incomeBudgetTotal,
    incomeActualTotal,
    incomeVarianceTotal,
    expenseBudgetTotal,
    expenseActualTotal,
    expenseVarianceTotal,
    endingBalance,
    carryoverStatement,
  };
}
