import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import { buildFinancialReportData } from "@/lib/domain/financials";
import { getDefaultFiscalYear } from "@/lib/domain/fiscal";
import { generateFinancialReportExcel } from "@/lib/export/excel-report";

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

    const xlsxBuffer = await generateFinancialReportExcel(report);
    const filename = `${fiscalYear}_${fund.code}_accounting_report${report.isProvisional ? "_provisional" : ""}.xlsx`;

    return new NextResponse(new Uint8Array(xlsxBuffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(
          `${report.title}${report.isProvisional ? "（暫定）" : ""}.xlsx`
        )}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
