-- =============================================================================
-- 0002_rls_policies.sql
-- 行レベルセキュリティ（RLS）：role_permissions テーブルと連動
-- =============================================================================

-- ヘルパー関数: 現在のログイン団員を取得
CREATE OR REPLACE FUNCTION public.current_member_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.members WHERE auth_user_id = auth.uid() AND status = 'active' LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_member_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.members WHERE auth_user_id = auth.uid() AND status = 'active' LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_member_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT is_admin FROM public.members WHERE auth_user_id = auth.uid() AND status = 'active' LIMIT 1), false);
$$;

-- 役職ごとの権限設定（role_permissions）をリアルタイム参照する関数
CREATE OR REPLACE FUNCTION public.has_permission(op text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.members m
    JOIN public.role_permissions rp ON rp.role = m.role
    WHERE m.auth_user_id = auth.uid()
      AND m.status = 'active'
      AND rp.operation = op
      AND rp.allowed = true
  );
$$;

-- RLS有効化
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fund_carryovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dues_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- members: 自分自身、または名簿閲覧・団員管理・承認権限を持つ場合のみ閲覧
CREATE POLICY members_select ON public.members FOR SELECT USING (
  id = public.current_member_id()
  OR public.has_permission('view_dues_matrix')
  OR public.has_permission('manage_members')
  OR public.has_permission('approve_requests')
  OR public.has_permission('manage_permissions')
);
CREATE POLICY members_modify ON public.members FOR ALL USING (
  public.has_permission('manage_members')
) WITH CHECK (
  public.has_permission('manage_members')
);

-- member_periods: 自分自身の在籍期間、または名簿閲覧/団員管理/承認権限
CREATE POLICY member_periods_select ON public.member_periods FOR SELECT USING (
  member_id = public.current_member_id()
  OR public.has_permission('view_dues_matrix')
  OR public.has_permission('manage_members')
  OR public.has_permission('approve_requests')
);
CREATE POLICY member_periods_modify ON public.member_periods FOR ALL USING (
  public.has_permission('manage_members')
) WITH CHECK (
  public.has_permission('manage_members')
);

-- マスタ類（fiscal_years, funds, fee_plans, categories）: 認証済み団員は申請フォーム用に閲覧可、変更はmanage_masters
CREATE POLICY fiscal_years_select ON public.fiscal_years FOR SELECT USING (public.current_member_id() IS NOT NULL);
CREATE POLICY fiscal_years_modify ON public.fiscal_years FOR ALL USING (
  public.has_permission('manage_masters') OR public.has_permission('manage_past_years') OR public.current_member_is_admin()
);

CREATE POLICY funds_select ON public.funds FOR SELECT USING (public.current_member_id() IS NOT NULL);
CREATE POLICY funds_modify ON public.funds FOR ALL USING (public.has_permission('manage_masters'));

CREATE POLICY fund_carryovers_select ON public.fund_carryovers FOR SELECT USING (
  public.has_permission('view_financials') OR public.has_permission('manage_masters') OR public.has_permission('export_reports')
);
CREATE POLICY fund_carryovers_modify ON public.fund_carryovers FOR ALL USING (public.has_permission('manage_masters'));

CREATE POLICY fee_plans_select ON public.fee_plans FOR SELECT USING (public.current_member_id() IS NOT NULL);
CREATE POLICY fee_plans_modify ON public.fee_plans FOR ALL USING (public.has_permission('manage_masters'));

CREATE POLICY categories_select ON public.categories FOR SELECT USING (public.current_member_id() IS NOT NULL);
CREATE POLICY categories_modify ON public.categories FOR ALL USING (public.has_permission('manage_masters'));

CREATE POLICY budgets_select ON public.budgets FOR SELECT USING (
  public.has_permission('view_financials') OR public.has_permission('manage_masters') OR public.has_permission('export_reports')
);
CREATE POLICY budgets_modify ON public.budgets FOR ALL USING (public.has_permission('manage_masters'));

-- requests: 自分の申請、または承認権限を持つ者
CREATE POLICY requests_select ON public.requests FOR SELECT USING (
  applicant_id = public.current_member_id()
  OR public.has_permission('approve_requests')
);
CREATE POLICY requests_insert ON public.requests FOR INSERT WITH CHECK (
  applicant_id = public.current_member_id()
);
CREATE POLICY requests_update ON public.requests FOR UPDATE USING (
  applicant_id = public.current_member_id()
  OR public.has_permission('approve_requests')
);

-- attachments: 対象申請を閲覧できる人のみ
CREATE POLICY attachments_select ON public.attachments FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.requests r
    WHERE r.id = attachments.request_id
      AND (r.applicant_id = public.current_member_id() OR public.has_permission('approve_requests'))
  )
);
CREATE POLICY attachments_insert ON public.attachments FOR INSERT WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.requests r
    WHERE r.id = attachments.request_id
      AND r.applicant_id = public.current_member_id()
  )
);

-- transactions: 収支閲覧・取引管理・報告書出力権限（および自分の立替返金確認用）
CREATE POLICY transactions_select ON public.transactions FOR SELECT USING (
  public.has_permission('view_financials')
  OR public.has_permission('manage_transactions')
  OR public.has_permission('export_reports')
  OR member_id = public.current_member_id()
);
CREATE POLICY transactions_modify ON public.transactions FOR ALL USING (
  public.has_permission('manage_transactions') OR public.has_permission('approve_requests')
);

-- dues_payments: 自分自身の納入記録、または名簿閲覧・承認・取引管理権限
CREATE POLICY dues_payments_select ON public.dues_payments FOR SELECT USING (
  member_id = public.current_member_id()
  OR public.has_permission('view_dues_matrix')
  OR public.has_permission('approve_requests')
  OR public.has_permission('manage_transactions')
);
CREATE POLICY dues_payments_modify ON public.dues_payments FOR ALL USING (
  public.has_permission('approve_requests') OR public.has_permission('manage_transactions')
);

-- report_notes
CREATE POLICY report_notes_select ON public.report_notes FOR SELECT USING (
  public.has_permission('export_reports') OR public.has_permission('view_financials')
);
CREATE POLICY report_notes_modify ON public.report_notes FOR ALL USING (
  public.has_permission('export_reports')
);

-- role_permissions: 全員が自分の権限判定のため閲覧可、変更は会計のみ
CREATE POLICY role_permissions_select ON public.role_permissions FOR SELECT USING (public.current_member_id() IS NOT NULL);
CREATE POLICY role_permissions_modify ON public.role_permissions FOR ALL USING (
  public.current_member_role() = '会計'
);

-- audit_logs: 操作履歴閲覧権限、または管理者ステータス
CREATE POLICY audit_logs_select ON public.audit_logs FOR SELECT USING (
  public.has_permission('view_audit_logs') OR public.current_member_is_admin()
);
CREATE POLICY audit_logs_insert ON public.audit_logs FOR INSERT WITH CHECK (
  public.current_member_id() IS NOT NULL
);

-- system_settings: メンテナンス状態の読取は全員可、更新は管理者のみ
CREATE POLICY system_settings_select ON public.system_settings FOR SELECT USING (true);
CREATE POLICY system_settings_modify ON public.system_settings FOR ALL USING (
  public.current_member_is_admin()
);

-- Storage バケット設定（非公開領収書ストレージ）
INSERT INTO storage.buckets (id, name, public)
VALUES ('receipts', 'receipts', false)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY receipts_upload ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'receipts');

CREATE POLICY receipts_read ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'receipts'
  AND (
    owner = auth.uid()
    OR public.has_permission('approve_requests')
    OR public.has_permission('manage_transactions')
  )
);
