import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import { calculateTotalExpectedDues } from "@/lib/domain/dues";
import { getFiscalYearMonths } from "@/lib/domain/fiscal";

export async function POST(req: Request) {
  try {
    const session = await requireSession();
    const body = (await req.json()) as { target_months?: string[]; fiscal_year?: number };
    const months = Array.isArray(body.target_months) ? body.target_months : [];

    const store = getDataStore();
    const db = await store.getFullSnapshot();
    const member = db.members.find((m) => m.id === session.member.id);
    if (!member) {
      return NextResponse.json({ error: "団員情報が見つかりません" }, { status: 404 });
    }
    const periods = db.member_periods.filter((p) => p.member_id === member.id);
    const feeMap = new Map(db.fee_plans.map((fp) => [fp.fiscal_year, fp]));
    const calc = calculateTotalExpectedDues(member, periods, feeMap, months);

    const paidMonths = db.dues_payments
      .filter((dp) => !dp.cancelled_at && !dp.is_entrance_fee && dp.member_id === member.id && dp.target_month)
      .map((dp) => dp.target_month!);

    const entrancePaid = db.dues_payments.some(
      (dp) => !dp.cancelled_at && dp.is_entrance_fee && dp.member_id === member.id
    );

    const pendingMonthsSet = new Set<string>();
    let entrancePending = false;
    for (const reqItem of db.requests) {
      if (reqItem.status !== "pending" || reqItem.applicant_id !== member.id) continue;
      if (reqItem.request_type === "dues_payment") {
        for (const ym of reqItem.target_months ?? []) {
          if (!paidMonths.includes(ym)) pendingMonthsSet.add(ym);
        }
      } else if (reqItem.request_type === "entrance_fee" && !entrancePaid) {
        entrancePending = true;
      }
    }
    const pendingMonths = Array.from(pendingMonthsSet).sort();

    const notApplicableMonths: string[] = [];
    let fiscalYearBreakdown: typeof calc.breakdown = [];
    if (body.fiscal_year && Number.isFinite(body.fiscal_year)) {
      const fyMonths = getFiscalYearMonths(Number(body.fiscal_year));
      const fyEval = calculateTotalExpectedDues(member, periods, feeMap, fyMonths);
      fiscalYearBreakdown = fyEval.breakdown;
      for (const item of fyEval.breakdown) {
        if (!item.applicable && !item.exempt) {
          notApplicableMonths.push(item.month);
        }
      }
    }

    return NextResponse.json({
      ...calc,
      fiscalYearBreakdown,
      paidMonths,
      pendingMonths,
      exemptAll: Boolean(member.dues_exempt),
      entranceExempt: Boolean(member.dues_exempt || member.entrance_fee_exempt),
      exemptMonths: member.exempt_months ?? [],
      notApplicableMonths,
      entrancePaid,
      entrancePending,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
