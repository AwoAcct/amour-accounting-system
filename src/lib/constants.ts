import type { MemberCategory, Operation, RefundMethod, RefundStatus, RequestStatus, RequestType, Role } from "./types";

export const ROLES: Role[] = ["会計", "会計補佐", "団長", "副団長", "幹部", "一般"];

export const MEMBER_CATEGORIES: MemberCategory[] = [
  "社会人",
  "大学生",
  "高校生",
  "社会人（借用）",
  "大学生（借用）",
  "高校生（借用）",
];

export const PARTS: string[] = [
  "指揮・その他",
  "Flute / Piccolo",
  "Oboe / Bassoon",
  "Clarinet",
  "Saxophone",
  "Trumpet",
  "Horn",
  "Trombone",
  "Euphonium",
  "Tuba",
  "Contrabass",
  "Percussion",
];

export function getPartSortIndex(part: string): number {
  const normalized = part === "Oboe / Fagotto" ? "Oboe / Bassoon" : part;
  const idx = PARTS.indexOf(normalized);
  return idx === -1 ? PARTS.length : idx;
}

/**
 * 団員の在団期間（休団期間を除いた概算日数）を計算して比較用に返す
 */
export function computeActiveTenureMs(
  member: { join_date: string; leave_date?: string | null },
  periods?: Array<{ start_month: string; end_month?: string | null; status: string }>
): number {
  let effectiveStartDate = member.join_date;
  if (periods && periods.length > 0) {
    const earliest = [...periods].sort((a, b) => a.start_month.localeCompare(b.start_month))[0];
    if (earliest && member.join_date.slice(0, 7) !== earliest.start_month) {
      effectiveStartDate = `${earliest.start_month}-01`;
    }
  }
  const startMs = Date.parse(effectiveStartDate);
  if (!Number.isFinite(startMs)) return 0;
  const endMs = member.leave_date ? Date.parse(member.leave_date) : Date.now();
  let total = endMs - startMs;

  // 休団期間があればその月数分（30日換算）を差し引く
  if (periods && periods.length > 0) {
    const nowYm = new Date().toISOString().slice(0, 7);
    const leaveYm = member.leave_date ? member.leave_date.slice(0, 7) : nowYm;
    let leaveMonths = 0;
    for (const p of periods) {
      if (p.status !== "休団") continue;
      const s = p.start_month;
      const e = p.end_month && p.end_month < leaveYm ? p.end_month : leaveYm;
      if (e >= s) {
        const [sy, sm] = s.split("-").map(Number);
        const [ey, em] = e.split("-").map(Number);
        leaveMonths += (ey - sy) * 12 + (em - sm) + 1;
      }
    }
    total -= leaveMonths * 30 * 24 * 60 * 60 * 1000;
  }
  return total;
}

/**
 * パート順 → 同一パート内は在団期間が長い順（入団が早い順）で比較
 */
export function compareMembersByPartAndTenure(
  a: { id: string; part: string; status: string; join_date: string; leave_date?: string | null; login_id: string },
  b: { id: string; part: string; status: string; join_date: string; leave_date?: string | null; login_id: string },
  periodsByMember?: Map<string, Array<{ start_month: string; end_month?: string | null; status: string }>>
): number {
  const partDiff = getPartSortIndex(a.part) - getPartSortIndex(b.part);
  if (partDiff !== 0) return partDiff;

  const tenureDiff =
    computeActiveTenureMs(b, periodsByMember?.get(b.id)) -
    computeActiveTenureMs(a, periodsByMember?.get(a.id));
  if (tenureDiff !== 0) return tenureDiff;

  const joinDiff = a.join_date.localeCompare(b.join_date);
  if (joinDiff !== 0) return joinDiff;

  return a.login_id.localeCompare(b.login_id);
}

export interface OperationMeta {
  key: Operation;
  label: string;
  description: string;
  fixedForAll?: boolean;
  fixedKaikeiOnly?: boolean;
}

export const OPERATIONS: OperationMeta[] = [
  {
    key: "own_requests",
    label: "自分の申請の作成・状況確認",
    description: "全員に固定（変更不可）",
    fixedForAll: true,
  },
  {
    key: "view_financials",
    label: "収支状況の閲覧",
    description: "収支表・月別/年度別比較・残高の閲覧",
  },
  {
    key: "view_dues_matrix",
    label: "団費納入状況（名簿）の閲覧",
    description: "団費集金名簿・未納者抽出の閲覧",
  },
  {
    key: "view_transactions",
    label: "取引一覧の閲覧",
    description: "収入・支出の取引明細一覧の閲覧（登録・取消は不可）",
  },
  {
    key: "approve_requests",
    label: "申請の承認・差戻し",
    description: "承認待ち一覧の確認・承認・差戻し・承認取り消し",
  },
  {
    key: "manage_transactions",
    label: "取引の登録・修正、返金管理",
    description: "取引の手入力・修正・取消、未返金一覧の更新",
  },
  {
    key: "manage_members",
    label: "団員ステータス・アカウント管理",
    description: "団員登録・ID/初期PW発行・PW再発行・在籍期間・区分・役職の変更",
  },
  {
    key: "manage_masters",
    label: "カテゴリ・予算・料金・会計区分・年度の設定",
    description: "各種マスタおよび年度の締め・繰越設定",
  },
  {
    key: "manage_past_years",
    label: "過去年度の取引の入力・申請受付の開閉",
    description: "導入前年度（2026年度等）の申請受付切替・取引入力",
  },
  {
    key: "export_reports",
    label: "会計報告書のPDF出力",
    description: "Amour・HoG会計報告書の作成・備考編集・PDF出力",
  },
  {
    key: "view_audit_logs",
    label: "操作履歴の閲覧",
    description: "承認・修正・権限変更などの操作履歴の閲覧",
  },
  {
    key: "manage_permissions",
    label: "権限設定（この表の変更）",
    description: "会計に固定（変更不可）。管理者ステータスの付与・解除も会計のみ",
    fixedKaikeiOnly: true,
  },
];

export const DEFAULT_ROLE_PERMISSIONS: Record<Role, Record<Operation, boolean>> = {
  会計: {
    own_requests: true,
    view_financials: true,
    view_dues_matrix: true,
    view_transactions: true,
    approve_requests: true,
    manage_transactions: true,
    manage_members: true,
    manage_masters: true,
    manage_past_years: true,
    export_reports: true,
    view_audit_logs: true,
    manage_permissions: true,
  },
  会計補佐: {
    own_requests: true,
    view_financials: true,
    view_dues_matrix: true,
    view_transactions: true,
    approve_requests: true,
    manage_transactions: true,
    manage_members: true,
    manage_masters: true,
    manage_past_years: true,
    export_reports: true,
    view_audit_logs: true,
    manage_permissions: false,
  },
  団長: {
    own_requests: true,
    view_financials: true,
    view_dues_matrix: true,
    view_transactions: false,
    approve_requests: false,
    manage_transactions: false,
    manage_members: false,
    manage_masters: false,
    manage_past_years: false,
    export_reports: false,
    view_audit_logs: false,
    manage_permissions: false,
  },
  副団長: {
    own_requests: true,
    view_financials: true,
    view_dues_matrix: true,
    view_transactions: false,
    approve_requests: false,
    manage_transactions: false,
    manage_members: false,
    manage_masters: false,
    manage_past_years: false,
    export_reports: false,
    view_audit_logs: false,
    manage_permissions: false,
  },
  幹部: {
    own_requests: true,
    view_financials: true,
    view_dues_matrix: true,
    view_transactions: false,
    approve_requests: false,
    manage_transactions: false,
    manage_members: false,
    manage_masters: false,
    manage_past_years: false,
    export_reports: false,
    view_audit_logs: false,
    manage_permissions: false,
  },
  一般: {
    own_requests: true,
    view_financials: false,
    view_dues_matrix: false,
    view_transactions: false,
    approve_requests: false,
    manage_transactions: false,
    manage_members: false,
    manage_masters: false,
    manage_past_years: false,
    export_reports: false,
    view_audit_logs: false,
    manage_permissions: false,
  },
};

export const REQUEST_TYPE_LABELS: Record<RequestType, string> = {
  dues_payment: "団費の支払い",
  entrance_fee: "入団費の支払い",
  other_income: "その他の入金（体験費・協賛金・HoG等）",
  reimbursement: "立替精算の請求",
  transport_fee: "運搬費の申請",
  direct_payment: "直接支払いの報告",
};

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  pending: "承認待ち",
  approved: "承認済み",
  rejected: "差戻し",
  cancelled: "承認取消",
};

export const REFUND_STATUS_LABELS: Record<RefundStatus, string> = {
  not_needed: "返金不要",
  unrefunded: "未返金",
  in_progress: "対応中",
  refunded: "返金済み",
  direct_payment: "直接支払い",
};

export const REFUND_METHOD_LABELS: Record<RefundMethod, string> = {
  bank_transfer: "振込",
  cash: "現金",
};

export const HANDOVER_CHECKLIST_ITEMS = [
  {
    id: "step1",
    step: 1,
    title: "新旧 会計・会計補佐の役職変更、管理者ステータスの付与・解除",
    detail: "団員管理画面で新しい会計・会計補佐の役職を変更（旧担当は「一般」等へ）。管理者ステータスの付与・解除は権限設定画面から会計が行う。",
  },
  {
    id: "step2",
    step: 2,
    title: "外部サービスの管理者引き継ぎ（ホスティング・DB・メール・Git）",
    detail: "Vercel・Supabase・Resend・ソースコード管理に新しい管理者を追加し、旧担当を削除する（アプリ外作業）。",
  },
  {
    id: "step3",
    step: 3,
    title: "通知先メールアドレスの更新確認",
    detail: "団員管理画面で、新しい会計・会計補佐の通知先メールアドレスが正しく設定されていることを確認する。",
  },
  {
    id: "step4",
    step: 4,
    title: "年度締め・前年度繰越金の確定と新年度設定",
    detail: "マスタ・年度管理で前年度の締めを実行し、新年度の予算・料金設定・団員の4月区分変更（一括更新）を行う。",
  },
  {
    id: "step5",
    step: 5,
    title: "前年度分の会計報告書PDF出力・Excelバックアップ保管",
    detail: "会計報告書をPDF出力し、システム管理画面からExcel書き出しを行って共有ドライブに保管する。",
  },
];
