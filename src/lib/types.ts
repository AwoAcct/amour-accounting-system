export type Role = "会計" | "会計補佐" | "団長" | "副団長" | "幹部" | "一般";

export type Operation =
  | "own_requests"
  | "view_financials"
  | "view_dues_matrix"
  | "view_transactions"
  | "approve_requests"
  | "manage_transactions"
  | "manage_members"
  | "manage_masters"
  | "manage_past_years"
  | "export_reports"
  | "view_audit_logs"
  | "manage_permissions";

export type MemberCategory =
  | "社会人"
  | "大学生"
  | "高校生"
  | "社会人（借用）"
  | "大学生（借用）"
  | "高校生（借用）";

export type MemberPeriodStatus = "在団" | "休団";
export type MemberAccountStatus = "active" | "resigned";

export type RequestType =
  | "dues_payment"
  | "entrance_fee"
  | "other_income"
  | "reimbursement"
  | "transport_fee"
  | "direct_payment";

export type RequestStatus = "pending" | "approved" | "rejected" | "cancelled";

export type TransactionType = "income" | "expense";

export type RefundStatus =
  | "not_needed"
  | "unrefunded"
  | "in_progress"
  | "refunded"
  | "direct_payment";

export type RefundMethod = "bank_transfer" | "cash";

export interface Member {
  id: string;
  auth_user_id?: string | null;
  login_id: string;
  password_hash?: string; // standalone mode only; never returned to client
  name: string;
  part: string;
  role: Role;
  is_admin: boolean;
  dues_exempt?: boolean;
  entrance_fee_exempt?: boolean;
  exempt_months?: string[]; // YYYY-MM[]
  join_date: string; // YYYY-MM-DD
  leave_date?: string | null; // YYYY-MM-DD
  status: MemberAccountStatus;
  notification_email?: string | null;
  bank_account_info?: string | null;
  must_change_password: boolean;
  failed_login_attempts: number;
  locked_until?: string | null;
  totp_secret?: string | null;
  totp_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export type PublicMember = Omit<Member, "password_hash" | "totp_secret">;

export interface MemberPeriod {
  id: string;
  member_id: string;
  start_month: string; // YYYY-MM
  end_month?: string | null; // YYYY-MM
  status: MemberPeriodStatus;
  category: MemberCategory;
  created_at: string;
}

export interface FiscalYear {
  year: number;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  status: "open" | "closed";
  accepting_requests: boolean;
  closed_at?: string | null;
  closed_by?: string | null;
  created_at: string;
}

export interface SignatureConfig {
  treasurerLabel: string;
  auditorTitle: string;
  auditorLabels: string[];
}

export interface Fund {
  id: string;
  code: string;
  name: string;
  report_title_template: string;
  carryover_text_template: string;
  has_carryover: boolean;
  signature_config: SignatureConfig;
  is_active: boolean;
  sort_order: number;
  created_at: string;
}

export interface FundCarryover {
  fiscal_year: number;
  fund_id: string;
  amount: number;
  source: "manual" | "auto_carryover";
  updated_at: string;
}

export interface FeePlan {
  fiscal_year: number;
  adult_fee: number;
  university_fee: number;
  high_school_fee: number;
  adult_rental_fee: number;
  university_rental_fee: number;
  high_school_rental_fee: number;
  leave_fee: number;
  entrance_fee: number;
  updated_at: string;
}

export interface Category {
  id: string;
  fund_id: string;
  type: TransactionType;
  name: string;
  parent_id?: string | null;
  system_key?: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
}

export interface Budget {
  id: string;
  fiscal_year: number;
  category_id: string;
  amount: number;
  updated_at: string;
}

export interface Attachment {
  id: string;
  request_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  created_at: string;
}

export interface AccountingRequest {
  id: string;
  request_type: RequestType;
  applicant_id: string;
  occurred_date: string; // YYYY-MM-DD
  fiscal_year: number;
  amount: number;
  expected_amount?: number | null;
  category_id?: string | null;
  fund_id: string;
  target_months: string[]; // YYYY-MM[]
  include_entrance_fee?: boolean;
  entrance_fee_amount?: number;
  preferred_refund_method?: RefundMethod | null;
  bank_account_info?: string | null;
  counterparty: string;
  description: string;
  status: RequestStatus;
  approver_id?: string | null;
  approved_at?: string | null;
  approver_comment?: string | null;
  bank_verified: boolean;
  is_self_approval: boolean;
  created_at: string;
  updated_at: string;
}

export interface Transaction {
  id: string;
  fiscal_year: number;
  transaction_date: string; // YYYY-MM-DD
  month: number; // 1..12
  type: TransactionType;
  category_id: string;
  fund_id: string;
  counterparty: string;
  member_id?: string | null;
  amount: number;
  refund_status: RefundStatus;
  refund_date?: string | null;
  refund_method?: RefundMethod | null;
  bank_verified: boolean;
  memo: string;
  request_id?: string | null;
  created_by?: string | null;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  cancel_reason?: string | null;
  created_at: string;
  updated_at: string;
}

export interface DuesPayment {
  id: string;
  member_id: string;
  fiscal_year: number;
  target_month?: string | null; // YYYY-MM or null for entrance_fee
  is_entrance_fee: boolean;
  amount: number;
  paid_date: string; // YYYY-MM-DD
  transaction_id: string;
  cancelled_at?: string | null;
  created_at: string;
}

export interface ReportNote {
  id: string;
  fiscal_year: number;
  fund_id: string;
  category_id: string;
  note: string;
  updated_by?: string | null;
  updated_at: string;
}

export interface RolePermission {
  role: Role;
  operation: Operation;
  allowed: boolean;
  updated_by?: string | null;
  updated_at: string;
}

export interface AuditLog {
  id: string;
  actor_id?: string | null;
  actor_name: string;
  action: string;
  target_type: string;
  target_id?: string | null;
  before_data?: Record<string, unknown> | null;
  after_data?: Record<string, unknown> | null;
  is_self_approval: boolean;
  created_at: string;
}

export interface SystemSettings {
  maintenance_mode: {
    enabled: boolean;
    message: string;
  };
  email_notifications: {
    enabled: boolean;
    from: string;
  };
  handover_checklist: Record<string, boolean>;
}

export interface SessionUser {
  member: PublicMember;
  permissions: Record<Operation, boolean>;
  storageMode: "supabase" | "local";
}
