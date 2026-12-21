-- =============================================================================
-- 0007_add_view_transactions_permission.sql
-- 「取引一覧の閲覧 (view_transactions)」を独立した権限として追加
-- =============================================================================

ALTER TABLE public.role_permissions DROP CONSTRAINT IF EXISTS role_permissions_operation_check;
ALTER TABLE public.role_permissions
  ADD CONSTRAINT role_permissions_operation_check CHECK (operation IN (
    'own_requests',
    'view_financials',
    'view_dues_matrix',
    'view_transactions',
    'approve_requests',
    'manage_transactions',
    'manage_members',
    'manage_masters',
    'manage_past_years',
    'export_reports',
    'view_audit_logs',
    'manage_permissions'
  ));

INSERT INTO public.role_permissions (role, operation, allowed) VALUES
  ('会計',     'view_transactions', true),
  ('会計補佐', 'view_transactions', true),
  ('団長',     'view_transactions', false),
  ('副団長',   'view_transactions', false),
  ('幹部',     'view_transactions', false),
  ('一般',     'view_transactions', false)
ON CONFLICT (role, operation) DO NOTHING;

DROP POLICY IF EXISTS transactions_select ON public.transactions;
CREATE POLICY transactions_select ON public.transactions FOR SELECT USING (
  public.has_permission('view_financials')
  OR public.has_permission('view_transactions')
  OR public.has_permission('manage_transactions')
  OR public.has_permission('export_reports')
  OR member_id = public.current_member_id()
);
