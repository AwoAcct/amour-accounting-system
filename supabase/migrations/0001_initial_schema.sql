-- =============================================================================
-- 0001_initial_schema.sql
-- Amour Wind Orchestra 会計Webシステム データベーススキーマ
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. 団員（アカウントと1対1）
CREATE TABLE IF NOT EXISTS public.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  login_id text UNIQUE NOT NULL CHECK (login_id ~ '^[A-Za-z0-9_-]{3,32}$'),
  name text NOT NULL,
  part text NOT NULL,
  role text NOT NULL CHECK (role IN ('会計', '会計補佐', '団長', '副団長', '幹部', '一般')),
  is_admin boolean NOT NULL DEFAULT false,
  dues_exempt boolean NOT NULL DEFAULT false,
  entrance_fee_exempt boolean NOT NULL DEFAULT false,
  exempt_months text[] NOT NULL DEFAULT '{}',
  join_date date NOT NULL,
  leave_date date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'resigned')),
  notification_email text,
  must_change_password boolean NOT NULL DEFAULT true,
  failed_login_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  totp_secret text,
  totp_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. 在籍期間（団費の計算元）
CREATE TABLE IF NOT EXISTS public.member_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  start_month text NOT NULL CHECK (start_month ~ '^\d{4}-\d{2}$'),
  end_month text CHECK (end_month IS NULL OR end_month ~ '^\d{4}-\d{2}$'),
  status text NOT NULL CHECK (status IN ('在団', '休団')),
  category text NOT NULL CHECK (category IN (
    '社会人', '大学生', '高校生',
    '社会人（借用）', '大学生（借用）', '高校生（借用）'
  )),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_member_periods_member ON public.member_periods(member_id, start_month);

-- 3. 年度
CREATE TABLE IF NOT EXISTS public.fiscal_years (
  year integer PRIMARY KEY CHECK (year BETWEEN 2000 AND 2100),
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  accepting_requests boolean NOT NULL DEFAULT true,
  closed_at timestamptz,
  closed_by uuid REFERENCES public.members(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. 会計区分（Amour / HoG など）
CREATE TABLE IF NOT EXISTS public.funds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  report_title_template text NOT NULL,
  carryover_text_template text NOT NULL,
  has_carryover boolean NOT NULL DEFAULT true,
  signature_config jsonb NOT NULL DEFAULT '{"treasurerLabel":"会計","auditorTitle":"監査の結果、間違いのないことを報告いたします。","auditorLabels":["会計補佐","会計補佐"]}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4b. 会計区分ごとの前年度繰越金
CREATE TABLE IF NOT EXISTS public.fund_carryovers (
  fiscal_year integer NOT NULL REFERENCES public.fiscal_years(year) ON DELETE CASCADE,
  fund_id uuid NOT NULL REFERENCES public.funds(id) ON DELETE CASCADE,
  amount integer NOT NULL DEFAULT 0,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'auto_carryover')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fiscal_year, fund_id)
);

-- 5. 年度ごとの料金設定
CREATE TABLE IF NOT EXISTS public.fee_plans (
  fiscal_year integer PRIMARY KEY REFERENCES public.fiscal_years(year) ON DELETE CASCADE,
  adult_fee integer NOT NULL DEFAULT 3000,
  university_fee integer NOT NULL DEFAULT 2500,
  high_school_fee integer NOT NULL DEFAULT 1500,
  adult_rental_fee integer NOT NULL DEFAULT 3500,
  university_rental_fee integer NOT NULL DEFAULT 3000,
  high_school_rental_fee integer NOT NULL DEFAULT 2000,
  leave_fee integer NOT NULL DEFAULT 500,
  entrance_fee integer NOT NULL DEFAULT 1000,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. カテゴリ（2階層）
CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fund_id uuid NOT NULL REFERENCES public.funds(id) ON DELETE RESTRICT,
  type text NOT NULL CHECK (type IN ('income', 'expense')),
  name text NOT NULL,
  parent_id uuid REFERENCES public.categories(id) ON DELETE RESTRICT,
  system_key text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_categories_fund_type ON public.categories(fund_id, type, sort_order);

-- 7. 予算
CREATE TABLE IF NOT EXISTS public.budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year integer NOT NULL REFERENCES public.fiscal_years(year) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  amount integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fiscal_year, category_id)
);

-- 8. 団員からの申請
CREATE TABLE IF NOT EXISTS public.requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type text NOT NULL CHECK (request_type IN (
    'dues_payment', 'entrance_fee', 'other_income', 'reimbursement', 'transport_fee', 'direct_payment'
  )),
  applicant_id uuid NOT NULL REFERENCES public.members(id),
  occurred_date date NOT NULL,
  fiscal_year integer NOT NULL REFERENCES public.fiscal_years(year),
  amount integer NOT NULL CHECK (amount > 0),
  expected_amount integer,
  category_id uuid REFERENCES public.categories(id),
  fund_id uuid NOT NULL REFERENCES public.funds(id),
  target_months text[] NOT NULL DEFAULT '{}',
  counterparty text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  approver_id uuid REFERENCES public.members(id),
  approved_at timestamptz,
  approver_comment text,
  bank_verified boolean NOT NULL DEFAULT false,
  is_self_approval boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_requests_status ON public.requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_requests_applicant ON public.requests(applicant_id, created_at DESC);

-- 9. 領収書・振込明細
CREATE TABLE IF NOT EXISTS public.attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 10. 取引（収入・支出）※物理削除は行わず cancelled_at で無効化
CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year integer NOT NULL REFERENCES public.fiscal_years(year),
  transaction_date date NOT NULL,
  month integer NOT NULL CHECK (month BETWEEN 1 AND 12),
  type text NOT NULL CHECK (type IN ('income', 'expense')),
  category_id uuid NOT NULL REFERENCES public.categories(id),
  fund_id uuid NOT NULL REFERENCES public.funds(id),
  counterparty text NOT NULL DEFAULT '',
  member_id uuid REFERENCES public.members(id),
  amount integer NOT NULL CHECK (amount >= 0),
  refund_status text NOT NULL DEFAULT 'not_needed' CHECK (refund_status IN (
    'not_needed', 'unrefunded', 'in_progress', 'refunded', 'direct_payment'
  )),
  refund_date date,
  refund_method text CHECK (refund_method IS NULL OR refund_method IN ('bank_transfer', 'cash')),
  bank_verified boolean NOT NULL DEFAULT false,
  memo text NOT NULL DEFAULT '',
  request_id uuid REFERENCES public.requests(id),
  created_by uuid REFERENCES public.members(id),
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES public.members(id),
  cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_transactions_fy_fund ON public.transactions(fiscal_year, fund_id, transaction_date);
CREATE INDEX IF NOT EXISTS idx_transactions_refund ON public.transactions(refund_status) WHERE cancelled_at IS NULL;

-- 11. 団費・入団費の納入記録
CREATE TABLE IF NOT EXISTS public.dues_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.members(id),
  fiscal_year integer NOT NULL REFERENCES public.fiscal_years(year),
  target_month text CHECK (target_month IS NULL OR target_month ~ '^\d{4}-\d{2}$'),
  is_entrance_fee boolean NOT NULL DEFAULT false,
  amount integer NOT NULL CHECK (amount >= 0),
  paid_date date NOT NULL,
  transaction_id uuid NOT NULL REFERENCES public.transactions(id),
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- 同じ団員・年度・月の重複を不可（取消済みを除く）
CREATE UNIQUE INDEX IF NOT EXISTS uq_dues_payments_active_month
  ON public.dues_payments(member_id, fiscal_year, target_month)
  WHERE cancelled_at IS NULL AND is_entrance_fee = false;
-- 同じ団員の入団費の重複を不可（取消済みを除く）
CREATE UNIQUE INDEX IF NOT EXISTS uq_dues_payments_active_entrance
  ON public.dues_payments(member_id)
  WHERE cancelled_at IS NULL AND is_entrance_fee = true;

-- 12. 報告書の備考
CREATE TABLE IF NOT EXISTS public.report_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_year integer NOT NULL REFERENCES public.fiscal_years(year) ON DELETE CASCADE,
  fund_id uuid NOT NULL REFERENCES public.funds(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES public.members(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fiscal_year, fund_id, category_id)
);

-- 13. 役職ごとの権限設定
CREATE TABLE IF NOT EXISTS public.role_permissions (
  role text NOT NULL CHECK (role IN ('会計', '会計補佐', '団長', '副団長', '幹部', '一般')),
  operation text NOT NULL CHECK (operation IN (
    'own_requests',
    'view_financials',
    'view_dues_matrix',
    'approve_requests',
    'manage_transactions',
    'manage_members',
    'manage_masters',
    'manage_past_years',
    'export_reports',
    'view_audit_logs',
    'manage_permissions'
  )),
  allowed boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES public.members(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role, operation)
);

-- 14. 操作履歴
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.members(id),
  actor_name text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  before_data jsonb,
  after_data jsonb,
  is_self_approval boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);

-- 15. システム設定（メンテナンスモード、通知設定、引き継ぎチェックリスト等）
CREATE TABLE IF NOT EXISTS public.system_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES public.members(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 集計ビュー: 年度×会計区分×カテゴリ×月 集計
CREATE OR REPLACE VIEW public.v_monthly_summary AS
SELECT
  t.fiscal_year,
  t.fund_id,
  t.type,
  t.category_id,
  t.month,
  SUM(t.amount)::bigint AS total_amount,
  COUNT(*)::integer AS tx_count
FROM public.transactions t
WHERE t.cancelled_at IS NULL
GROUP BY t.fiscal_year, t.fund_id, t.type, t.category_id, t.month;
