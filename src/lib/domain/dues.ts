import { compareMembersByPartAndTenure } from "../constants";
import type { AccountingRequest, DuesPayment, FeePlan, Member, MemberCategory, MemberPeriod } from "../types";
import { getFiscalYearFromDate, getFiscalYearMonths, toYearMonth } from "./fiscal";

export const DEFAULT_FEE_PLAN: Omit<FeePlan, "fiscal_year" | "updated_at"> = {
  adult_fee: 3000,
  university_fee: 2500,
  high_school_fee: 1500,
  adult_rental_fee: 3500,
  university_rental_fee: 3000,
  high_school_rental_fee: 2000,
  leave_fee: 500,
  entrance_fee: 1000,
};

export function getMonthlyRateForCategory(category: MemberCategory, feePlan: FeePlan | Omit<FeePlan, "fiscal_year" | "updated_at">): number {
  switch (category) {
    case "社会人":
      return feePlan.adult_fee;
    case "大学生":
      return feePlan.university_fee;
    case "高校生":
      return feePlan.high_school_fee;
    case "社会人（借用）":
      return feePlan.adult_rental_fee;
    case "大学生（借用）":
      return feePlan.university_rental_fee;
    case "高校生（借用）":
      return feePlan.high_school_rental_fee;
  }
}

export type DuesCellState =
  | "paid"
  | "pending"
  | "unpaid"
  | "on_leave_paid"
  | "on_leave_pending"
  | "on_leave_unpaid"
  | "exempt"
  | "not_applicable";

export interface MonthlyDuesEvaluation {
  month: string; // YYYY-MM
  fiscalYear: number;
  applicable: boolean;
  periodStatus: "在団" | "休団" | null;
  category: MemberCategory | null;
  expectedAmount: number;
  paidAmount: number;
  paidDate: string | null;
  paymentId: string | null;
  state: DuesCellState;
}

/**
 * 指定月 (YYYY-MM) における団員の在籍期間を特定する
 * - 登録されている現在の在籍期間（member_periods）を優先して判定する
 * - 退団した翌月以降: 対象外（退団した月までは対象）
 * - 複数期間がある場合は start_month が新しい方を優先
 */
export function findPeriodForMonth(
  member: Pick<Member, "join_date" | "leave_date">,
  periods: MemberPeriod[],
  month: string
): MemberPeriod | null {
  if (member.leave_date) {
    const leaveMonth = toYearMonth(member.leave_date);
    if (month > leaveMonth) return null;
  }

  const matching = periods
    .filter((p) => p.start_month <= month && (!p.end_month || month <= p.end_month))
    .sort((a, b) => b.start_month.localeCompare(a.start_month) || b.created_at.localeCompare(a.created_at));

  return matching[0] ?? null;
}

/**
 * 指定月 (YYYY-MM) の請求額をルール通りに算出（第6章）
 * - 休団中の月は区分・借用に関わらず一律 休団費（初期500円）
 * - 在団中の月は区分の月額（借用加算込み）
 * - 対象外は 0円
 */
export function calculateExpectedMonthDues(
  member: Pick<Member, "join_date" | "leave_date" | "dues_exempt" | "exempt_months">,
  periods: MemberPeriod[],
  feePlansByYear: Map<number, FeePlan>,
  month: string
): { applicable: boolean; exempt: boolean; status: "在団" | "休団" | null; category: MemberCategory | null; amount: number } {
  const period = findPeriodForMonth(member, periods, month);
  if (!period) {
    return { applicable: false, exempt: false, status: null, category: null, amount: 0 };
  }
  const isMonthExempt = Boolean(member.dues_exempt) || (member.exempt_months ?? []).includes(month);
  if (isMonthExempt) {
    return {
      applicable: false,
      exempt: true,
      status: period.status,
      category: period.category,
      amount: 0,
    };
  }
  const fy = getFiscalYearFromDate(`${month}-01`);
  const feePlan = feePlansByYear.get(fy) ?? DEFAULT_FEE_PLAN;
  if (period.status === "休団") {
    return {
      applicable: true,
      exempt: false,
      status: "休団",
      category: period.category,
      amount: feePlan.leave_fee,
    };
  }
  return {
    applicable: true,
    exempt: false,
    status: "在団",
    category: period.category,
    amount: getMonthlyRateForCategory(period.category, feePlan),
  };
}

/**
 * 複数対象月の合計請求額を算出（団費支払い申請の自動提案・承認時不一致チェック用）
 */
export function calculateTotalExpectedDues(
  member: Pick<Member, "join_date" | "leave_date" | "dues_exempt" | "exempt_months">,
  periods: MemberPeriod[],
  feePlansByYear: Map<number, FeePlan>,
  months: string[]
): { total: number; breakdown: Array<{ month: string; amount: number; status: "在団" | "休団" | null; category: MemberCategory | null; applicable: boolean; exempt: boolean }> } {
  const breakdown = months.map((month) => {
    const res = calculateExpectedMonthDues(member, periods, feePlansByYear, month);
    return { month, ...res };
  });
  const total = breakdown.reduce((sum, item) => sum + item.amount, 0);
  return { total, breakdown };
}

export interface MemberDuesMatrixRow {
  member: Pick<Member, "id" | "login_id" | "name" | "part" | "role" | "join_date" | "leave_date" | "status" | "dues_exempt" | "entrance_fee_exempt" | "exempt_months">;
  currentCategory: MemberCategory | null;
  currentPeriodStatus: "在団" | "休団" | "退団" | null;
  entranceFee: {
    applicableInYear: boolean;
    exempt: boolean;
    expectedAmount: number;
    paid: boolean;
    pending: boolean;
    paidDate: string | null;
    paidAmount: number;
  };
  months: MonthlyDuesEvaluation[];
  totalExpected: number;
  totalPaid: number;
  totalUnpaid: number;
  unpaidMonthCount: number;
}

export function buildDuesMatrixForYear(
  fiscalYear: number,
  members: Member[],
  allPeriods: MemberPeriod[],
  feePlans: FeePlan[],
  allPayments: DuesPayment[],
  allRequests: AccountingRequest[] = []
): MemberDuesMatrixRow[] {
  const fyMonths = getFiscalYearMonths(fiscalYear);
  const feePlansByYear = new Map<number, FeePlan>(feePlans.map((fp) => [fp.fiscal_year, fp]));
  const activePayments = allPayments.filter((p) => !p.cancelled_at);
  const feePlan = feePlansByYear.get(fiscalYear) ?? DEFAULT_FEE_PLAN;

  const pendingDuesByMember = new Map<string, Set<string>>();
  const pendingEntranceMembers = new Set<string>();
  for (const req of allRequests) {
    if (req.status !== "pending") continue;
    if (req.request_type === "dues_payment") {
      const set = pendingDuesByMember.get(req.applicant_id) ?? new Set<string>();
      for (const ym of req.target_months ?? []) {
        set.add(ym);
      }
      pendingDuesByMember.set(req.applicant_id, set);
    } else if (req.request_type === "entrance_fee") {
      pendingEntranceMembers.add(req.applicant_id);
    }
  }

  const periodsByMember = new Map<string, MemberPeriod[]>();
  for (const p of allPeriods) {
    const list = periodsByMember.get(p.member_id) ?? [];
    list.push(p);
    periodsByMember.set(p.member_id, list);
  }
  const sortedMembers = [...members].sort((a, b) =>
    compareMembersByPartAndTenure(a, b, periodsByMember)
  );

  return sortedMembers.map((member) => {
    const memberPeriods = periodsByMember.get(member.id) ?? [];
    const memberPayments = activePayments.filter((p) => p.member_id === member.id);

    const earliestPeriod = [...memberPeriods].sort((a, b) => a.start_month.localeCompare(b.start_month))[0];
    const joinFy = earliestPeriod
      ? getFiscalYearFromDate(`${earliestPeriod.start_month}-01`)
      : getFiscalYearFromDate(member.join_date);
    const entrancePayment = memberPayments.find((p) => p.is_entrance_fee);
    const entranceExempt = Boolean(member.dues_exempt || member.entrance_fee_exempt);
    const entranceApplicableInYear = !entranceExempt && joinFy === fiscalYear;
    const entrancePending = !entrancePayment && pendingEntranceMembers.has(member.id);
    const pendingMonthsForMember = pendingDuesByMember.get(member.id);

    const months: MonthlyDuesEvaluation[] = fyMonths.map((month) => {
      const calc = calculateExpectedMonthDues(member, memberPeriods, feePlansByYear, month);
      const payment = memberPayments.find((p) => !p.is_entrance_fee && p.target_month === month);
      const isPending = !payment && Boolean(pendingMonthsForMember?.has(month));

      let state: DuesCellState;
      if (calc.exempt) {
        state = "exempt";
      } else if (!calc.applicable) {
        state = "not_applicable";
      } else if (calc.status === "休団") {
        state = payment ? "on_leave_paid" : isPending ? "on_leave_pending" : "on_leave_unpaid";
      } else {
        state = payment ? "paid" : isPending ? "pending" : "unpaid";
      }

      return {
        month,
        fiscalYear,
        applicable: calc.applicable,
        periodStatus: calc.status,
        category: calc.category,
        expectedAmount: calc.amount,
        paidAmount: payment?.amount ?? 0,
        paidDate: payment?.paid_date ?? null,
        paymentId: payment?.id ?? null,
        state,
      };
    });

    const monthExpected = months.reduce((s, m) => s + m.expectedAmount, 0);
    const monthPaid = months.reduce((s, m) => s + m.paidAmount, 0);
    const entranceExpected = entranceApplicableInYear ? feePlan.entrance_fee : 0;
    const entrancePaid = entranceApplicableInYear && entrancePayment ? entrancePayment.amount : 0;

    const totalExpected = monthExpected + entranceExpected;
    const totalPaid = monthPaid + entrancePaid;
    const unpaidMonths = months.filter(
      (m) =>
        m.state === "unpaid" ||
        m.state === "pending" ||
        m.state === "on_leave_unpaid" ||
        m.state === "on_leave_pending"
    );
    const unpaidMonthAmount = unpaidMonths.reduce((s, m) => s + Math.max(0, m.expectedAmount - m.paidAmount), 0);
    const unpaidEntranceAmount = entranceApplicableInYear && !entrancePayment ? entranceExpected : 0;

    // 最新の在籍期間から現在の区分を取得
    const latestPeriod =
      [...memberPeriods].sort(
        (a, b) => b.start_month.localeCompare(a.start_month) || b.created_at.localeCompare(a.created_at)
      )[0] ?? null;

    return {
      member: {
        id: member.id,
        login_id: member.login_id,
        name: member.name,
        part: member.part,
        role: member.role,
        join_date: member.join_date,
        leave_date: member.leave_date,
        status: member.status,
        dues_exempt: Boolean(member.dues_exempt),
        entrance_fee_exempt: Boolean(member.entrance_fee_exempt),
        exempt_months: member.exempt_months ?? [],
      },
      currentCategory: latestPeriod?.category ?? null,
      currentPeriodStatus: member.status === "resigned" ? "退団" : (latestPeriod?.status ?? null),
      entranceFee: {
        applicableInYear: entranceApplicableInYear,
        exempt: entranceExempt,
        expectedAmount: entranceExpected,
        paid: Boolean(entrancePayment),
        pending: entrancePending,
        paidDate: entrancePayment?.paid_date ?? null,
        paidAmount: entrancePayment?.amount ?? 0,
      },
      months,
      totalExpected,
      totalPaid,
      totalUnpaid: unpaidMonthAmount + unpaidEntranceAmount,
      unpaidMonthCount: unpaidMonths.length + (unpaidEntranceAmount > 0 ? 1 : 0),
    };
  });
}
