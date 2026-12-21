-- =============================================================================
-- 0004_seed_data.sql
-- 初期データ（権限マトリクス、会計区分、年度、料金設定、初期カテゴリ）
-- =============================================================================

-- 1. 役職ごとの権限設定（4.2 初期値）
INSERT INTO public.role_permissions (role, operation, allowed) VALUES
  -- 会計（すべて○・固定）
  ('会計', 'own_requests', true),
  ('会計', 'view_financials', true),
  ('会計', 'view_dues_matrix', true),
  ('会計', 'approve_requests', true),
  ('会計', 'manage_transactions', true),
  ('会計', 'manage_members', true),
  ('会計', 'manage_masters', true),
  ('会計', 'manage_past_years', true),
  ('会計', 'export_reports', true),
  ('会計', 'view_audit_logs', true),
  ('会計', 'manage_permissions', true),
  -- 会計補佐
  ('会計補佐', 'own_requests', true),
  ('会計補佐', 'view_financials', true),
  ('会計補佐', 'view_dues_matrix', true),
  ('会計補佐', 'approve_requests', true),
  ('会計補佐', 'manage_transactions', true),
  ('会計補佐', 'manage_members', true),
  ('会計補佐', 'manage_masters', true),
  ('会計補佐', 'manage_past_years', true),
  ('会計補佐', 'export_reports', true),
  ('会計補佐', 'view_audit_logs', true),
  ('会計補佐', 'manage_permissions', false),
  -- 団長
  ('団長', 'own_requests', true),
  ('団長', 'view_financials', true),
  ('団長', 'view_dues_matrix', true),
  ('団長', 'approve_requests', false),
  ('団長', 'manage_transactions', false),
  ('団長', 'manage_members', false),
  ('団長', 'manage_masters', false),
  ('団長', 'manage_past_years', false),
  ('団長', 'export_reports', false),
  ('団長', 'view_audit_logs', false),
  ('団長', 'manage_permissions', false),
  -- 副団長
  ('副団長', 'own_requests', true),
  ('副団長', 'view_financials', true),
  ('副団長', 'view_dues_matrix', true),
  ('副団長', 'approve_requests', false),
  ('副団長', 'manage_transactions', false),
  ('副団長', 'manage_members', false),
  ('副団長', 'manage_masters', false),
  ('副団長', 'manage_past_years', false),
  ('副団長', 'export_reports', false),
  ('副団長', 'view_audit_logs', false),
  ('副団長', 'manage_permissions', false),
  -- 幹部
  ('幹部', 'own_requests', true),
  ('幹部', 'view_financials', true),
  ('幹部', 'view_dues_matrix', true),
  ('幹部', 'approve_requests', false),
  ('幹部', 'manage_transactions', false),
  ('幹部', 'manage_members', false),
  ('幹部', 'manage_masters', false),
  ('幹部', 'manage_past_years', false),
  ('幹部', 'export_reports', false),
  ('幹部', 'view_audit_logs', false),
  ('幹部', 'manage_permissions', false),
  -- 一般
  ('一般', 'own_requests', true),
  ('一般', 'view_financials', false),
  ('一般', 'view_dues_matrix', false),
  ('一般', 'approve_requests', false),
  ('一般', 'manage_transactions', false),
  ('一般', 'manage_members', false),
  ('一般', 'manage_masters', false),
  ('一般', 'manage_past_years', false),
  ('一般', 'export_reports', false),
  ('一般', 'view_audit_logs', false),
  ('一般', 'manage_permissions', false)
ON CONFLICT (role, operation) DO NOTHING;

-- 2. 会計区分（Amour / HoG）
INSERT INTO public.funds (id, code, name, report_title_template, carryover_text_template, has_carryover, sort_order) VALUES
  (
    '11111111-1111-4111-8111-111111111111',
    'amour',
    'Amour',
    '{year}年度 Amour Wind Orchestra 会計報告書',
    '差引残高 {amount} 円は、{next_year}年度に繰越いたします。',
    true,
    1
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    'hog',
    'HoG',
    '{year}年度 HoG 会計報告書',
    '差引残高 {amount} 円は、HoG会計として精算・保管いたします。',
    false,
    2
  )
ON CONFLICT (code) DO NOTHING;

-- 3. 年度設定（2026年度から開始。2027年度は年度締めまたは管理画面から追加）
INSERT INTO public.fiscal_years (year, start_date, end_date, status, accepting_requests) VALUES
  (2026, '2026-04-01', '2027-03-31', 'open', true)
ON CONFLICT (year) DO NOTHING;

-- 4. 料金設定（6.1 初期値・入団費1,000円）
INSERT INTO public.fee_plans (
  fiscal_year, adult_fee, university_fee, high_school_fee,
  adult_rental_fee, university_rental_fee, high_school_rental_fee,
  leave_fee, entrance_fee
) VALUES
  (2026, 3000, 2500, 1500, 3500, 3000, 2000, 500, 1000)
ON CONFLICT (fiscal_year) DO NOTHING;

-- 5. 初期カテゴリ（9.2 参考資料準拠・Amour）
-- Amour 収入
INSERT INTO public.categories (id, fund_id, type, name, parent_id, system_key, sort_order) VALUES
  ('a1000001-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'income', '入団金', NULL, 'entrance_fee', 10),
  ('a1000002-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'income', '団費', NULL, 'dues', 20),
  ('a1000003-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'income', '体験費', NULL, NULL, 30),
  ('a1000004-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'income', '協賛金', NULL, NULL, 40),
  ('a1000005-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'income', '雑収入', NULL, NULL, 50),
  ('a1000006-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111', 'income', '前年度繰越金', NULL, 'carryover', 60),
  ('a1000007-0000-4000-8000-000000000007', '11111111-1111-4111-8111-111111111111', 'income', 'その他', NULL, NULL, 70)
ON CONFLICT (id) DO NOTHING;

-- Amour 支出（大項目）
INSERT INTO public.categories (id, fund_id, type, name, parent_id, system_key, sort_order) VALUES
  ('a2000001-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'expense', '練習会場使用費', NULL, NULL, 10),
  ('a2000002-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'expense', '備品代', NULL, NULL, 20),
  ('a2000003-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'expense', '楽器代', NULL, NULL, 30),
  ('a2000004-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'expense', '運搬代', NULL, NULL, 40),
  ('a2000005-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'expense', '倉庫代', NULL, NULL, 50),
  ('a2000006-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111', 'expense', '楽譜代', NULL, NULL, 60),
  ('a2000007-0000-4000-8000-000000000007', '11111111-1111-4111-8111-111111111111', 'expense', '娯楽費', NULL, NULL, 70),
  ('a2000008-0000-4000-8000-000000000008', '11111111-1111-4111-8111-111111111111', 'expense', '交際費', NULL, NULL, 80),
  ('a2000009-0000-4000-8000-000000000009', '11111111-1111-4111-8111-111111111111', 'expense', '事務用品費', NULL, NULL, 90),
  ('a2000010-0000-4000-8000-000000000010', '11111111-1111-4111-8111-111111111111', 'expense', '定演運営費', NULL, NULL, 100),
  ('a2000011-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'expense', '雑費', NULL, NULL, 110),
  ('a2000012-0000-4000-8000-000000000012', '11111111-1111-4111-8111-111111111111', 'expense', '打楽器積み立て', NULL, NULL, 120),
  ('a2000013-0000-4000-8000-000000000013', '11111111-1111-4111-8111-111111111111', 'expense', 'その他', NULL, NULL, 130)
ON CONFLICT (id) DO NOTHING;

-- Amour 支出（小項目: 定演運営費・その他）
INSERT INTO public.categories (id, fund_id, type, name, parent_id, system_key, sort_order) VALUES
  ('a2100001-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'expense', '施設費', 'a2000010-0000-4000-8000-000000000010', NULL, 101),
  ('a2100002-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'expense', '楽器代', 'a2000010-0000-4000-8000-000000000010', NULL, 102),
  ('a2100003-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'expense', '賛助出演経費', 'a2000010-0000-4000-8000-000000000010', NULL, 103),
  ('a2100004-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'expense', '雑費', 'a2000010-0000-4000-8000-000000000010', NULL, 104),
  ('a2100005-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'expense', '広報代', 'a2000010-0000-4000-8000-000000000010', NULL, 105),
  ('a2130001-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'expense', 'その他', 'a2000013-0000-4000-8000-000000000013', NULL, 131),
  ('a2130002-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'expense', '謝礼', 'a2000013-0000-4000-8000-000000000013', NULL, 132),
  ('a2130003-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'expense', '著作権使用料', 'a2000013-0000-4000-8000-000000000013', NULL, 133),
  ('a2130004-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'expense', '施設費', 'a2000013-0000-4000-8000-000000000013', NULL, 134),
  ('a2130005-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'expense', '現金残高不足', 'a2000013-0000-4000-8000-000000000013', 'cash_shortage', 135)
ON CONFLICT (id) DO NOTHING;

-- HoG 収入・支出（初期カテゴリ）
INSERT INTO public.categories (id, fund_id, type, name, parent_id, system_key, sort_order) VALUES
  ('b1000001-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'income', '参加費', NULL, NULL, 10),
  ('b1000002-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'income', '協賛金', NULL, NULL, 20),
  ('b1000003-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'income', '雑収入', NULL, NULL, 30),
  ('b1000004-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222', 'income', 'その他', NULL, NULL, 40),
  ('b2000001-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'expense', '会場費', NULL, NULL, 10),
  ('b2000002-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'expense', '楽器・運搬費', NULL, NULL, 20),
  ('b2000003-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'expense', '広報費', NULL, NULL, 30),
  ('b2000004-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222', 'expense', '謝礼', NULL, NULL, 40),
  ('b2000005-0000-4000-8000-000000000005', '22222222-2222-4222-8222-222222222222', 'expense', '雑費', NULL, NULL, 50),
  ('b2000006-0000-4000-8000-000000000006', '22222222-2222-4222-8222-222222222222', 'expense', 'その他', NULL, NULL, 60)
ON CONFLICT (id) DO NOTHING;

-- 6. システム初期設定
INSERT INTO public.system_settings (key, value) VALUES
  ('maintenance_mode', '{"enabled": false, "message": "現在メンテナンス中です。しばらくお待ちください。"}'::jsonb),
  ('email_notifications', '{"enabled": true, "from": "accounting@amour-wind.example.com"}'::jsonb)
ON CONFLICT (key) DO NOTHING;
