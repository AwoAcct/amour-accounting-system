-- =============================================================================
-- 0006_relax_login_id_check.sql
-- ログインIDの文字数下限（3文字以上）を撤廃し、1〜64文字の半角英数字・記号を許可
-- =============================================================================

ALTER TABLE public.members DROP CONSTRAINT IF EXISTS members_login_id_check;
ALTER TABLE public.members
  ADD CONSTRAINT members_login_id_check CHECK (login_id ~ '^[A-Za-z0-9_-]{1,64}$');
