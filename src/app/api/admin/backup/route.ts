import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import { getDefaultFiscalYear } from "@/lib/domain/fiscal";
import { generateBackupExcelWorkbook } from "@/lib/export/excel-export";

export async function GET(req: Request) {
  try {
    await requireSession({ requireAdmin: true, allowDuringMaintenance: true });
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format") || "xlsx";
    const store = getDataStore();
    const db = await store.getFullSnapshot();
    const sortedYears = [...db.fiscal_years].sort((a, b) => b.year - a.year);
    const fiscalYear = Number(searchParams.get("fiscalYear") || getDefaultFiscalYear(sortedYears));

    if (format === "json") {
      const payload = JSON.stringify(db, null, 2);
      return new NextResponse(payload, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="amour_backup_${new Date().toISOString().slice(0, 10)}.json"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const buf = await generateBackupExcelWorkbook(db, fiscalYear);
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="amour_accounting_${fiscalYear}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
