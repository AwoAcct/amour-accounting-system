import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import {
  allocateDuesWaterfall,
  calculateTotalExpectedDues,
  DEFAULT_FEE_PLAN,
  getPaidAmountByMonth,
} from "@/lib/domain/dues";
import { getFiscalYearMonths } from "@/lib/domain/fiscal";

export async function POST(req: Request) {
  try {
    const session = await requireSession();
    const body = (await req.json()) as {
      target_months?: string[];
      fiscal_year?: number;
      custom_amount?: number | null;
      include_entrance_fee?: boolean;
    };
    const months = Array.isArray(body.target_months) ? body.target_months : [];

    const store = getDataStore();
    const db = await store.getFullSnapshot();
    const member = db.members.find((m) => m.id === session.member.id);
    if (!member) {
      return NextResponse.json({ error: "団員情報が見つかりません" }, { status: 404 });
    }
    const periods = db.member_periods.filter((p) => p.member_id === member.id);
    const feeMap = new Map(db.fee_plans.map((fp) => [fp.fiscal_year, fp]));
    const paidByMonth = getPaidAmountByMonth(db.dues_payments, member.id);

    const rawCalc = calculateTotalExpectedDues(member, periods, feeMap, months);
    const breakdown = rawCalc.breakdown.map((item) => {
      const paidAmount = paidByMonth.get(item.month) ?? 0;
      const remainingAmount = item.applicable ? Math.max(0, item.amount - paidAmount) : 0;
      return {
        ...item,
        paidAmount,
        remainingAmount,
      };
    });
    const total = breakdown.reduce((sum, item) => sum + item.remainingAmount, 0);

    const entrancePaid = db.dues_payments.some(
      (dp) => !dp.cancelled_at && dp.is_entrance_fee && dp.member_id === member.id
    );
    const entranceExempt = Boolean(member.dues_exempt || member.entrance_fee_exempt);

    const targetFy =
      body.fiscal_year && Number.isFinite(body.fiscal_year)
        ? Number(body.fiscal_year)
        : db.fiscal_years[0]?.year ?? 2026;
    const entranceFeeAmount = entranceExempt
      ? 0
      : (feeMap.get(targetFy)?.entrance_fee ?? DEFAULT_FEE_PLAN.entrance_fee);

    const paidMonths: string[] = [];
    const notApplicableMonths: string[] = [];
    const fyMonths = getFiscalYearMonths(targetFy);
    const fyEval = calculateTotalExpectedDues(member, periods, feeMap, fyMonths);
    const fiscalYearBreakdown = fyEval.breakdown.map((item) => {
      const paidAmount = paidByMonth.get(item.month) ?? 0;
      const remainingAmount = item.applicable ? Math.max(0, item.amount - paidAmount) : 0;
      const isFullyPaid = item.applicable && item.amount > 0 && paidAmount >= item.amount;
      if (isFullyPaid) {
        paidMonths.push(item.month);
      } else if (!item.applicable && !item.exempt) {
        notApplicableMonths.push(item.month);
      }
      return {
        ...item,
        paidAmount,
        remainingAmount,
      };
    });

    const pendingMonthsSet = new Set<string>();
    let entrancePending = false;
    for (const reqItem of db.requests) {
      if (reqItem.status !== "pending" || reqItem.applicant_id !== member.id) continue;
      if (reqItem.request_type === "dues_payment") {
        for (const ym of reqItem.target_months ?? []) {
          if (!paidMonths.includes(ym)) pendingMonthsSet.add(ym);
        }
        if (reqItem.include_entrance_fee && !entrancePaid) {
          entrancePending = true;
        }
      } else if (reqItem.request_type === "entrance_fee" && !entrancePaid) {
        entrancePending = true;
      }
    }
    const pendingMonths = Array.from(pendingMonthsSet).sort();

    // 任意金額が入力された場合の充当プレビュー
    let allocationPreview = null;
    if (body.custom_amount && Number.isFinite(body.custom_amount) && body.custom_amount > 0) {
      const entPortion =
        body.include_entrance_fee && !entrancePaid && !entranceExempt
          ? Math.min(Math.round(body.custom_amount), entranceFeeAmount)
          : 0;
      const duesPortion = Math.max(0, Math.round(body.custom_amount) - entPortion);
      allocationPreview = {
        entranceAmount: entPortion,
        duesAllocations:
          duesPortion > 0
            ? allocateDuesWaterfall({
                member,
                periods,
                feePlansByYear: feeMap,
                existingPayments: db.dues_payments,
                targetMonths: months,
                paymentAmount: duesPortion,
              })
            : [],
      };
    }

    return NextResponse.json({
      total,
      breakdown,
      fiscalYearBreakdown,
      paidMonths,
      pendingMonths,
      exemptAll: Boolean(member.dues_exempt),
      entranceExempt,
      entranceFeeAmount,
      exemptMonths: member.exempt_months ?? [],
      notApplicableMonths,
      entrancePaid,
      entrancePending,
      allocationPreview,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
