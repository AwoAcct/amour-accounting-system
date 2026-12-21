import { DEFAULT_ROLE_PERMISSIONS, OPERATIONS, ROLES } from "../constants";
import { hashPassword } from "../security/password";
import type {
  AccountingRequest,
  Attachment,
  AuditLog,
  Budget,
  Category,
  DuesPayment,
  FeePlan,
  FiscalYear,
  Fund,
  FundCarryover,
  Member,
  MemberCategory,
  MemberPeriod,
  ReportNote,
  Role,
  RolePermission,
  SystemSettings,
  Transaction,
} from "../types";

export interface DatabaseState {
  members: Member[];
  member_periods: MemberPeriod[];
  fiscal_years: FiscalYear[];
  funds: Fund[];
  fund_carryovers: FundCarryover[];
  fee_plans: FeePlan[];
  categories: Category[];
  budgets: Budget[];
  requests: AccountingRequest[];
  attachments: Attachment[];
  transactions: Transaction[];
  dues_payments: DuesPayment[];
  report_notes: ReportNote[];
  role_permissions: RolePermission[];
  audit_logs: AuditLog[];
  system_settings: SystemSettings;
}

export const AMOUR_FUND_ID = "11111111-1111-4111-8111-111111111111";
export const HOG_FUND_ID = "22222222-2222-4222-8222-222222222222";

export const CAT_IDS = {
  // Amour Income
  entrance_fee: "a1000001-0000-4000-8000-000000000001",
  dues: "a1000002-0000-4000-8000-000000000002",
  trial_fee: "a1000003-0000-4000-8000-000000000003",
  sponsor: "a1000004-0000-4000-8000-000000000004",
  misc_income: "a1000005-0000-4000-8000-000000000005",
  carryover: "a1000006-0000-4000-8000-000000000006",
  other_income: "a1000007-0000-4000-8000-000000000007",
  // Amour Expense Majors
  venue: "a2000001-0000-4000-8000-000000000001",
  equipment: "a2000002-0000-4000-8000-000000000002",
  instrument: "a2000003-0000-4000-8000-000000000003",
  transport: "a2000004-0000-4000-8000-000000000004",
  warehouse: "a2000005-0000-4000-8000-000000000005",
  sheet_music: "a2000006-0000-4000-8000-000000000006",
  recreation: "a2000007-0000-4000-8000-000000000007",
  hospitality: "a2000008-0000-4000-8000-000000000008",
  office: "a2000009-0000-4000-8000-000000000009",
  concert_parent: "a2000010-0000-4000-8000-000000000010",
  misc_expense: "a2000011-0000-4000-8000-000000000011",
  percussion_reserve: "a2000012-0000-4000-8000-000000000012",
  other_expense_parent: "a2000013-0000-4000-8000-000000000013",
  // Amour Expense Minors (定演運営費)
  concert_facility: "a2100001-0000-4000-8000-000000000001",
  concert_instrument: "a2100002-0000-4000-8000-000000000002",
  concert_guest: "a2100003-0000-4000-8000-000000000003",
  concert_misc: "a2100004-0000-4000-8000-000000000004",
  concert_pr: "a2100005-0000-4000-8000-000000000005",
  // Amour Expense Minors (その他)
  other_other: "a2130001-0000-4000-8000-000000000001",
  other_honorarium: "a2130002-0000-4000-8000-000000000002",
  other_copyright: "a2130003-0000-4000-8000-000000000003",
  other_facility: "a2130004-0000-4000-8000-000000000004",
  other_cash_shortage: "a2130005-0000-4000-8000-000000000005",
  // HoG Income & Expense
  hog_fee: "b1000001-0000-4000-8000-000000000001",
  hog_sponsor: "b1000002-0000-4000-8000-000000000002",
  hog_misc_in: "b1000003-0000-4000-8000-000000000003",
  hog_other_in: "b1000004-0000-4000-8000-000000000004",
  hog_venue: "b2000001-0000-4000-8000-000000000001",
  hog_transport: "b2000002-0000-4000-8000-000000000002",
  hog_pr: "b2000003-0000-4000-8000-000000000003",
  hog_honorarium: "b2000004-0000-4000-8000-000000000004",
  hog_misc_out: "b2000005-0000-4000-8000-000000000005",
  hog_other_out: "b2000006-0000-4000-8000-000000000006",
} as const;

interface SeedMemberSpec {
  login_id: string;
  name: string;
  part: string;
  role: Role;
  is_admin?: boolean;
  category: MemberCategory;
  join_date?: string;
  notification_email?: string | null;
}

// 初期アカウント（会計1名のみ・他の団員は団員管理画面から1件ずつ登録）
const SEED_MEMBER_SPECS: SeedMemberSpec[] = [
  { login_id: "kaikei01", name: "佐藤 花子", part: "Clarinet", role: "会計", is_admin: true, category: "大学生", join_date: "2024-04-01", notification_email: "kaikei@amour-wind.example.com" },
];

export const INITIAL_CARRYOVER_AMOUNT = 143311;

export function createInitialSeedState(): DatabaseState {
  const now = "2026-04-01T00:00:00.000Z";
  const demoPasswordHash = hashPassword("amour2027");

  const role_permissions: RolePermission[] = [];
  for (const role of ROLES) {
    for (const op of OPERATIONS) {
      role_permissions.push({
        role,
        operation: op.key,
        allowed: DEFAULT_ROLE_PERMISSIONS[role][op.key],
        updated_by: null,
        updated_at: now,
      });
    }
  }

  const funds: Fund[] = [
    {
      id: AMOUR_FUND_ID,
      code: "amour",
      name: "Amour",
      report_title_template: "{year}年度 Amour Wind Orchestra 会計報告書",
      carryover_text_template: "差引残高 {amount} 円は、{next_year}年度に繰越いたします。",
      has_carryover: true,
      signature_config: {
        treasurerLabel: "会計",
        auditorTitle: "監査の結果、間違いのないことを報告いたします。",
        auditorLabels: ["会計補佐", "会計補佐"],
      },
      is_active: true,
      sort_order: 1,
      created_at: now,
    },
    {
      id: HOG_FUND_ID,
      code: "hog",
      name: "HoG",
      report_title_template: "{year}年度 HoG 会計報告書",
      carryover_text_template: "差引残高 {amount} 円は、HoG会計として精算・保管いたします。",
      has_carryover: false,
      signature_config: {
        treasurerLabel: "会計",
        auditorTitle: "監査の結果、間違いのないことを報告いたします。",
        auditorLabels: ["会計補佐", "会計補佐"],
      },
      is_active: true,
      sort_order: 2,
      created_at: now,
    },
  ];

  const fiscal_years: FiscalYear[] = [
    {
      year: 2026,
      start_date: "2026-04-01",
      end_date: "2027-03-31",
      status: "open",
      accepting_requests: true,
      closed_at: null,
      closed_by: null,
      created_at: now,
    },
  ];

  const fee_plans: FeePlan[] = [
    {
      fiscal_year: 2026,
      adult_fee: 3000,
      university_fee: 2500,
      high_school_fee: 1500,
      adult_rental_fee: 3500,
      university_rental_fee: 3000,
      high_school_rental_fee: 2000,
      leave_fee: 500,
      entrance_fee: 1000,
      updated_at: now,
    },
  ];

  const categories: Category[] = [
    // Amour Income
    { id: CAT_IDS.entrance_fee, fund_id: AMOUR_FUND_ID, type: "income", name: "入団金", parent_id: null, system_key: "entrance_fee", sort_order: 10, is_active: true, created_at: now },
    { id: CAT_IDS.dues, fund_id: AMOUR_FUND_ID, type: "income", name: "団費", parent_id: null, system_key: "dues", sort_order: 20, is_active: true, created_at: now },
    { id: CAT_IDS.trial_fee, fund_id: AMOUR_FUND_ID, type: "income", name: "体験費", parent_id: null, system_key: null, sort_order: 30, is_active: true, created_at: now },
    { id: CAT_IDS.sponsor, fund_id: AMOUR_FUND_ID, type: "income", name: "協賛金", parent_id: null, system_key: null, sort_order: 40, is_active: true, created_at: now },
    { id: CAT_IDS.misc_income, fund_id: AMOUR_FUND_ID, type: "income", name: "雑収入", parent_id: null, system_key: null, sort_order: 50, is_active: true, created_at: now },
    { id: CAT_IDS.carryover, fund_id: AMOUR_FUND_ID, type: "income", name: "前年度繰越金", parent_id: null, system_key: "carryover", sort_order: 60, is_active: true, created_at: now },
    { id: CAT_IDS.other_income, fund_id: AMOUR_FUND_ID, type: "income", name: "その他", parent_id: null, system_key: null, sort_order: 70, is_active: true, created_at: now },
    // Amour Expense Majors
    { id: CAT_IDS.venue, fund_id: AMOUR_FUND_ID, type: "expense", name: "練習会場使用費", parent_id: null, system_key: null, sort_order: 10, is_active: true, created_at: now },
    { id: CAT_IDS.equipment, fund_id: AMOUR_FUND_ID, type: "expense", name: "備品代", parent_id: null, system_key: null, sort_order: 20, is_active: true, created_at: now },
    { id: CAT_IDS.instrument, fund_id: AMOUR_FUND_ID, type: "expense", name: "楽器代", parent_id: null, system_key: null, sort_order: 30, is_active: true, created_at: now },
    { id: CAT_IDS.transport, fund_id: AMOUR_FUND_ID, type: "expense", name: "運搬代", parent_id: null, system_key: null, sort_order: 40, is_active: true, created_at: now },
    { id: CAT_IDS.warehouse, fund_id: AMOUR_FUND_ID, type: "expense", name: "倉庫代", parent_id: null, system_key: null, sort_order: 50, is_active: true, created_at: now },
    { id: CAT_IDS.sheet_music, fund_id: AMOUR_FUND_ID, type: "expense", name: "楽譜代", parent_id: null, system_key: null, sort_order: 60, is_active: true, created_at: now },
    { id: CAT_IDS.recreation, fund_id: AMOUR_FUND_ID, type: "expense", name: "娯楽費", parent_id: null, system_key: null, sort_order: 70, is_active: true, created_at: now },
    { id: CAT_IDS.hospitality, fund_id: AMOUR_FUND_ID, type: "expense", name: "交際費", parent_id: null, system_key: null, sort_order: 80, is_active: true, created_at: now },
    { id: CAT_IDS.office, fund_id: AMOUR_FUND_ID, type: "expense", name: "事務用品費", parent_id: null, system_key: null, sort_order: 90, is_active: true, created_at: now },
    { id: CAT_IDS.concert_parent, fund_id: AMOUR_FUND_ID, type: "expense", name: "定演運営費", parent_id: null, system_key: null, sort_order: 100, is_active: true, created_at: now },
    { id: CAT_IDS.misc_expense, fund_id: AMOUR_FUND_ID, type: "expense", name: "雑費", parent_id: null, system_key: null, sort_order: 110, is_active: true, created_at: now },
    { id: CAT_IDS.percussion_reserve, fund_id: AMOUR_FUND_ID, type: "expense", name: "打楽器積み立て", parent_id: null, system_key: null, sort_order: 120, is_active: true, created_at: now },
    { id: CAT_IDS.other_expense_parent, fund_id: AMOUR_FUND_ID, type: "expense", name: "その他", parent_id: null, system_key: null, sort_order: 130, is_active: true, created_at: now },
    // Amour Expense Minors
    { id: CAT_IDS.concert_facility, fund_id: AMOUR_FUND_ID, type: "expense", name: "施設費", parent_id: CAT_IDS.concert_parent, system_key: null, sort_order: 101, is_active: true, created_at: now },
    { id: CAT_IDS.concert_instrument, fund_id: AMOUR_FUND_ID, type: "expense", name: "楽器代", parent_id: CAT_IDS.concert_parent, system_key: null, sort_order: 102, is_active: true, created_at: now },
    { id: CAT_IDS.concert_guest, fund_id: AMOUR_FUND_ID, type: "expense", name: "賛助出演経費", parent_id: CAT_IDS.concert_parent, system_key: null, sort_order: 103, is_active: true, created_at: now },
    { id: CAT_IDS.concert_misc, fund_id: AMOUR_FUND_ID, type: "expense", name: "雑費", parent_id: CAT_IDS.concert_parent, system_key: null, sort_order: 104, is_active: true, created_at: now },
    { id: CAT_IDS.concert_pr, fund_id: AMOUR_FUND_ID, type: "expense", name: "広報代", parent_id: CAT_IDS.concert_parent, system_key: null, sort_order: 105, is_active: true, created_at: now },
    { id: CAT_IDS.other_other, fund_id: AMOUR_FUND_ID, type: "expense", name: "その他", parent_id: CAT_IDS.other_expense_parent, system_key: null, sort_order: 131, is_active: true, created_at: now },
    { id: CAT_IDS.other_honorarium, fund_id: AMOUR_FUND_ID, type: "expense", name: "謝礼", parent_id: CAT_IDS.other_expense_parent, system_key: null, sort_order: 132, is_active: true, created_at: now },
    { id: CAT_IDS.other_copyright, fund_id: AMOUR_FUND_ID, type: "expense", name: "著作権使用料", parent_id: CAT_IDS.other_expense_parent, system_key: null, sort_order: 133, is_active: true, created_at: now },
    { id: CAT_IDS.other_facility, fund_id: AMOUR_FUND_ID, type: "expense", name: "施設費", parent_id: CAT_IDS.other_expense_parent, system_key: null, sort_order: 134, is_active: true, created_at: now },
    { id: CAT_IDS.other_cash_shortage, fund_id: AMOUR_FUND_ID, type: "expense", name: "現金残高不足", parent_id: CAT_IDS.other_expense_parent, system_key: "cash_shortage", sort_order: 135, is_active: true, created_at: now },
    // HoG Categories
    { id: CAT_IDS.hog_fee, fund_id: HOG_FUND_ID, type: "income", name: "参加費", parent_id: null, system_key: null, sort_order: 10, is_active: true, created_at: now },
    { id: CAT_IDS.hog_sponsor, fund_id: HOG_FUND_ID, type: "income", name: "協賛金", parent_id: null, system_key: null, sort_order: 20, is_active: true, created_at: now },
    { id: CAT_IDS.hog_misc_in, fund_id: HOG_FUND_ID, type: "income", name: "雑収入", parent_id: null, system_key: null, sort_order: 30, is_active: true, created_at: now },
    { id: CAT_IDS.hog_other_in, fund_id: HOG_FUND_ID, type: "income", name: "その他", parent_id: null, system_key: null, sort_order: 40, is_active: true, created_at: now },
    { id: CAT_IDS.hog_venue, fund_id: HOG_FUND_ID, type: "expense", name: "会場費", parent_id: null, system_key: null, sort_order: 10, is_active: true, created_at: now },
    { id: CAT_IDS.hog_transport, fund_id: HOG_FUND_ID, type: "expense", name: "楽器・運搬費", parent_id: null, system_key: null, sort_order: 20, is_active: true, created_at: now },
    { id: CAT_IDS.hog_pr, fund_id: HOG_FUND_ID, type: "expense", name: "広報費", parent_id: null, system_key: null, sort_order: 30, is_active: true, created_at: now },
    { id: CAT_IDS.hog_honorarium, fund_id: HOG_FUND_ID, type: "expense", name: "謝礼", parent_id: null, system_key: null, sort_order: 40, is_active: true, created_at: now },
    { id: CAT_IDS.hog_misc_out, fund_id: HOG_FUND_ID, type: "expense", name: "雑費", parent_id: null, system_key: null, sort_order: 50, is_active: true, created_at: now },
    { id: CAT_IDS.hog_other_out, fund_id: HOG_FUND_ID, type: "expense", name: "その他", parent_id: null, system_key: null, sort_order: 60, is_active: true, created_at: now },
  ];

  // 44名の団員と在籍期間を生成
  const members: Member[] = [];
  const member_periods: MemberPeriod[] = [];

  SEED_MEMBER_SPECS.forEach((spec, index) => {
    const num = String(index + 1).padStart(4, "0");
    const id = `m000${num}-0000-4000-8000-00000000${num}`;
    const joinDate = spec.join_date ?? "2026-04-01";
    members.push({
      id,
      login_id: spec.login_id,
      password_hash: demoPasswordHash,
      name: spec.name,
      part: spec.part,
      role: spec.role,
      is_admin: Boolean(spec.is_admin),
      dues_exempt: false,
      entrance_fee_exempt: false,
      exempt_months: [],
      join_date: joinDate,
      leave_date: null,
      status: "active",
      notification_email: spec.notification_email ?? null,
      must_change_password: false,
      failed_login_attempts: 0,
      locked_until: null,
      totp_secret: null,
      totp_enabled: false,
      created_at: now,
      updated_at: now,
    });
    member_periods.push({
      id: `p-${num}`,
      member_id: id,
      start_month: joinDate.slice(0, 7),
      end_month: null,
      status: "在団",
      category: spec.category,
      created_at: now,
    });
  });

  // 前年度繰越金: 143,311円（Amour・2026年度）
  const fund_carryovers: FundCarryover[] = [
    { fiscal_year: 2026, fund_id: AMOUR_FUND_ID, amount: INITIAL_CARRYOVER_AMOUNT, source: "manual", updated_at: now },
  ];

  // 予算は前年度繰越金のみ初期反映（その他は運用試験時に画面から設定可能）
  const budgets: Budget[] = [
    { id: "b26-carryover", fiscal_year: 2026, category_id: CAT_IDS.carryover, amount: INITIAL_CARRYOVER_AMOUNT, updated_at: now },
  ];

  // 申請・取引・納入記録・備考はすべて空（0件）
  const requests: AccountingRequest[] = [];
  const attachments: Attachment[] = [];
  const transactions: Transaction[] = [];
  const dues_payments: DuesPayment[] = [];
  const report_notes: ReportNote[] = [];

  const audit_logs: AuditLog[] = [
    {
      id: "log-init-01",
      actor_id: members[0].id,
      actor_name: members[0].name,
      action: "system.initialize",
      target_type: "system",
      target_id: "seed",
      before_data: null,
      after_data: {
        message: "運用試験用初期データを作成しました（団員44名・前年度繰越金143,311円・申請/取引0件）",
      },
      is_self_approval: false,
      created_at: now,
    },
  ];

  const system_settings: SystemSettings = {
    maintenance_mode: {
      enabled: false,
      message: "現在システムメンテナンス中です。しばらくお待ちください。",
    },
    email_notifications: {
      enabled: true,
      from: process.env.MAIL_FROM || "accounting@amour-wind.example.com",
    },
    handover_checklist: {},
  };

  return {
    members,
    member_periods,
    fiscal_years,
    funds,
    fund_carryovers,
    fee_plans,
    categories,
    budgets,
    requests,
    attachments,
    transactions,
    dues_payments,
    report_notes,
    role_permissions,
    audit_logs,
    system_settings,
  };
}
