import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import { buildFinancialReportData } from "@/lib/domain/financials";
import { getDefaultFiscalYear } from "@/lib/domain/fiscal";

export async function GET(req: Request) {
  try {
    await requireSession({ permission: "export_reports" });
    const { searchParams } = new URL(req.url);
    const store = getDataStore();
    const db = await store.getFullSnapshot();

    const sortedYears = [...db.fiscal_years].sort((a, b) => b.year - a.year);
    const fiscalYear = Number(searchParams.get("fiscalYear") || getDefaultFiscalYear(sortedYears));
    const fyObj = db.fiscal_years.find((y) => y.year === fiscalYear) ?? sortedYears[0];
    if (!fyObj) {
      return NextResponse.json({ error: "年度設定が見つかりません" }, { status: 404 });
    }

    const activeFunds = db.funds.filter((f) => f.is_active).sort((a, b) => a.sort_order - b.sort_order);
    const fundId = searchParams.get("fundId") || activeFunds[0]?.id;
    const fund = activeFunds.find((f) => f.id === fundId) ?? activeFunds[0];
    if (!fund) {
      return NextResponse.json({ error: "会計区分が見つかりません" }, { status: 404 });
    }

    const startDate = searchParams.get("startDate") || undefined;
    const endDate = searchParams.get("endDate") || undefined;

    const report = buildFinancialReportData({
      fiscalYear,
      fiscalYearObj: fyObj,
      fund,
      startDate,
      endDate,
      carryovers: db.fund_carryovers,
      categories: db.categories,
      budgets: db.budgets,
      transactions: db.transactions,
      reportNotes: db.report_notes,
    });

    return NextResponse.json({
      fiscalYears: sortedYears,
      funds: activeFunds,
      report,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requireSession({ permission: "export_reports" });
    const body = (await req.json()) as {
      fiscalYear: number;
      fundId: string;
      notes: Array<{ category_id: string; note: string }>;
    };
    const store = getDataStore();
    await store.upsertReportNotes(
      {
        id: session.member.id,
        name: session.member.name,
        role: session.member.role,
        is_admin: session.member.is_admin,
      },
      body.fiscalYear,
      body.fundId,
      body.notes || []
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
