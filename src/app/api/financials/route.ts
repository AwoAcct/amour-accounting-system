import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import { getDefaultFiscalYear } from "@/lib/domain/fiscal";
import {
  buildIncomeExpenseSheet,
  buildMonthlyComparison,
  buildYearlyComparison,
  computeFundBalancesForYear,
} from "@/lib/domain/financials";

export async function GET(req: Request) {
  try {
    await requireSession({ permission: "view_financials" });
    const { searchParams } = new URL(req.url);

    const store = getDataStore();
    const db = await store.getFullSnapshot();
    const sortedYears = [...db.fiscal_years].sort((a, b) => b.year - a.year);
    const defaultYear = getDefaultFiscalYear(sortedYears);

    const fiscalYear = Number(searchParams.get("fiscalYear") || defaultYear);
    const compareYear = Number(searchParams.get("compareYear") || fiscalYear - 1);
    const fundFilter = searchParams.get("fundId") || "all";
    const selectedMonth = Number(searchParams.get("month") || 4);

    const balances = computeFundBalancesForYear({
      fiscalYear,
      funds: db.funds,
      carryovers: db.fund_carryovers,
      transactions: db.transactions,
    });

    const sheet = buildIncomeExpenseSheet({
      fiscalYear,
      fundFilter,
      funds: db.funds,
      carryovers: db.fund_carryovers,
      categories: db.categories,
      budgets: db.budgets,
      transactions: db.transactions,
    });

    const monthlyComparison = buildMonthlyComparison({
      fiscalYear,
      fundFilter,
      funds: db.funds,
      carryovers: db.fund_carryovers,
      categories: db.categories,
      budgets: db.budgets,
      transactions: db.transactions,
      selectedMonth,
    });

    const yearlyComparison = buildYearlyComparison({
      fiscalYears: db.fiscal_years,
      baseYear: fiscalYear,
      compareYear,
      fundFilter,
      funds: db.funds,
      carryovers: db.fund_carryovers,
      categories: db.categories,
      budgets: db.budgets,
      transactions: db.transactions,
    });

    const cashShortageCategory = db.categories.find((c) => c.system_key === "cash_shortage") ?? null;
    const amourFund = db.funds.find((f) => f.code === "amour") ?? db.funds[0] ?? null;

    return NextResponse.json({
      fiscalYears: sortedYears,
      funds: db.funds.filter((f) => f.is_active).sort((a, b) => a.sort_order - b.sort_order),
      balances,
      sheet,
      monthlyComparison,
      yearlyComparison,
      adjustmentMeta: {
        cashShortageCategoryId: cashShortageCategory?.id ?? null,
        amourFundId: amourFund?.id ?? null,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
