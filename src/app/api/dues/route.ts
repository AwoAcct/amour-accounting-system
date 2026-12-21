import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import { buildDuesMatrixForYear } from "@/lib/domain/dues";
import { getDefaultFiscalYear } from "@/lib/domain/fiscal";

export async function GET(req: Request) {
  try {
    const session = await requireSession();
    const { searchParams } = new URL(req.url);
    const mineOnly = searchParams.get("mine") === "1";

    if (!mineOnly && !session.permissions.view_dues_matrix) {
      return NextResponse.json({ error: "団費集金名簿を閲覧する権限がありません" }, { status: 403 });
    }

    const store = getDataStore();
    const db = await store.getFullSnapshot();
    const sortedYears = [...db.fiscal_years].sort((a, b) => b.year - a.year);
    const fiscalYear = Number(searchParams.get("fiscalYear") || getDefaultFiscalYear(sortedYears));

    const targetMembers = mineOnly
      ? db.members.filter((m) => m.id === session.member.id)
      : db.members;

    const matrix = buildDuesMatrixForYear(
      fiscalYear,
      targetMembers,
      db.member_periods,
      db.fee_plans,
      db.dues_payments,
      db.requests
    );

    const feePlan = db.fee_plans.find((fp) => fp.fiscal_year === fiscalYear) ?? null;

    return NextResponse.json({
      fiscalYear,
      fiscalYears: sortedYears,
      feePlan,
      matrix,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
