-- =============================================================================
-- 0003_rpc_functions.sql
-- アトミック承認・承認取り消し・年度締め/解除・権限保護トリガー
-- =============================================================================

-- 日付から年度（4月始まり）を判定する関数
CREATE OR REPLACE FUNCTION public.get_fiscal_year(d date)
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE WHEN EXTRACT(MONTH FROM d) >= 4
    THEN EXTRACT(YEAR FROM d)::integer
    ELSE (EXTRACT(YEAR FROM d) - 1)::integer
  END;
$$;

-- 5.2 承認処理（1回のトランザクションでまとめて実行）
CREATE OR REPLACE FUNCTION public.approve_request(
  p_request_id uuid,
  p_actor_id uuid,
  p_bank_verified boolean,
  p_override_amount integer DEFAULT NULL,
  p_override_date date DEFAULT NULL,
  p_override_category_id uuid DEFAULT NULL,
  p_override_fund_id uuid DEFAULT NULL,
  p_comment text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members%ROWTYPE;
  v_req public.requests%ROWTYPE;
  v_fy public.fiscal_years%ROWTYPE;
  v_final_amount integer;
  v_final_date date;
  v_final_fy integer;
  v_final_month integer;
  v_final_category_id uuid;
  v_final_fund_id uuid;
  v_tx_type text;
  v_refund_status text;
  v_tx_id uuid;
  v_is_self boolean;
  v_month_str text;
  v_month_fy integer;
  v_per_month_amount integer;
  v_remaining integer;
  v_idx integer;
  v_month_count integer;
  v_allowed boolean;
BEGIN
  -- 1. 操作者の権限確認
  SELECT * INTO v_actor FROM public.members WHERE id = p_actor_id AND status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION '操作者が見つからないか、無効なアカウントです';
  END IF;

  SELECT allowed INTO v_allowed
  FROM public.role_permissions
  WHERE role = v_actor.role AND operation = 'approve_requests';

  IF NOT COALESCE(v_allowed, false) THEN
    RAISE EXCEPTION '承認権限がありません';
  END IF;

  -- 行ロックで二重承認を防止
  SELECT * INTO v_req FROM public.requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '申請が見つかりません';
  END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'この申請はすでに処理済みです（現在の状態: %）', v_req.status;
  END IF;

  IF NOT COALESCE(p_bank_verified, false) THEN
    RAISE EXCEPTION '「口座確認済み」にチェックを入れてください';
  END IF;

  v_is_self := (v_actor.id = v_req.applicant_id);

  -- 2. 修正値の反映
  v_final_amount := COALESCE(p_override_amount, v_req.amount);
  v_final_date := COALESCE(p_override_date, v_req.occurred_date);
  v_final_fund_id := COALESCE(p_override_fund_id, v_req.fund_id);
  v_final_category_id := COALESCE(p_override_category_id, v_req.category_id);

  IF v_final_amount <= 0 THEN
    RAISE EXCEPTION '金額は1円以上である必要があります';
  END IF;

  v_final_fy := public.get_fiscal_year(v_final_date);
  v_final_month := EXTRACT(MONTH FROM v_final_date)::integer;

  SELECT * INTO v_fy FROM public.fiscal_years WHERE year = v_final_fy;
  IF NOT FOUND THEN
    RAISE EXCEPTION '%年度の設定が存在しません', v_final_fy;
  END IF;
  IF v_fy.status = 'closed' THEN
    RAISE EXCEPTION '%年度はすでに締め済みのため記帳できません', v_final_fy;
  END IF;

  -- 種別ごとの取引種別・カテゴリ・返金ステータス
  IF v_req.request_type = 'dues_payment' THEN
    v_tx_type := 'income';
    v_refund_status := 'not_needed';
    IF v_final_category_id IS NULL THEN
      SELECT id INTO v_final_category_id FROM public.categories WHERE system_key = 'dues' AND fund_id = v_final_fund_id LIMIT 1;
    END IF;
  ELSIF v_req.request_type = 'entrance_fee' THEN
    v_tx_type := 'income';
    v_refund_status := 'not_needed';
    IF v_final_category_id IS NULL THEN
      SELECT id INTO v_final_category_id FROM public.categories WHERE system_key = 'entrance_fee' AND fund_id = v_final_fund_id LIMIT 1;
    END IF;
  ELSIF v_req.request_type = 'other_income' THEN
    v_tx_type := 'income';
    v_refund_status := 'not_needed';
  ELSIF v_req.request_type = 'reimbursement' THEN
    v_tx_type := 'expense';
    v_refund_status := 'unrefunded';
  ELSIF v_req.request_type = 'transport_fee' THEN
    v_tx_type := 'expense';
    v_refund_status := 'unrefunded';
    IF v_final_category_id IS NULL THEN
      SELECT id INTO v_final_category_id FROM public.categories WHERE name = '運搬代' AND fund_id = v_final_fund_id LIMIT 1;
    END IF;
  ELSIF v_req.request_type = 'direct_payment' THEN
    v_tx_type := 'expense';
    v_refund_status := 'direct_payment';
  END IF;

  IF v_final_category_id IS NULL THEN
    RAISE EXCEPTION 'カテゴリが指定されていません';
  END IF;

  -- 4. 取引テーブルに登録
  INSERT INTO public.transactions (
    fiscal_year, transaction_date, month, type, category_id, fund_id,
    counterparty, member_id, amount, refund_status, bank_verified,
    memo, request_id, created_by
  ) VALUES (
    v_final_fy, v_final_date, v_final_month, v_tx_type, v_final_category_id, v_final_fund_id,
    v_req.counterparty, v_req.applicant_id, v_final_amount, v_refund_status, true,
    v_req.description, v_req.id, v_actor.id
  ) RETURNING id INTO v_tx_id;

  -- 5. 団費・入団費の納入記録を作成（重複時はエラーで全体ロールバック）
  IF v_req.request_type = 'dues_payment' THEN
    v_month_count := COALESCE(array_length(v_req.target_months, 1), 0);
    IF v_month_count = 0 THEN
      RAISE EXCEPTION '団費の対象月が指定されていません';
    END IF;
    v_per_month_amount := v_final_amount / v_month_count;
    v_remaining := v_final_amount - (v_per_month_amount * v_month_count);
    v_idx := 0;
    FOREACH v_month_str IN ARRAY v_req.target_months LOOP
      v_idx := v_idx + 1;
      v_month_fy := public.get_fiscal_year((v_month_str || '-01')::date);
      IF EXISTS (
        SELECT 1 FROM public.dues_payments
        WHERE member_id = v_req.applicant_id
          AND fiscal_year = v_month_fy
          AND target_month = v_month_str
          AND cancelled_at IS NULL
          AND is_entrance_fee = false
      ) THEN
        RAISE EXCEPTION '対象月 % はすでに納入済みです（二重計上防止）', v_month_str;
      END IF;
      INSERT INTO public.dues_payments (
        member_id, fiscal_year, target_month, is_entrance_fee, amount, paid_date, transaction_id
      ) VALUES (
        v_req.applicant_id, v_month_fy, v_month_str, false,
        v_per_month_amount + CASE WHEN v_idx = v_month_count THEN v_remaining ELSE 0 END,
        v_final_date, v_tx_id
      );
    END LOOP;
  ELSIF v_req.request_type = 'entrance_fee' THEN
    IF EXISTS (
      SELECT 1 FROM public.dues_payments
      WHERE member_id = v_req.applicant_id
        AND is_entrance_fee = true
        AND cancelled_at IS NULL
    ) THEN
      RAISE EXCEPTION 'この団員の入団費はすでに納入済みです';
    END IF;
    INSERT INTO public.dues_payments (
      member_id, fiscal_year, target_month, is_entrance_fee, amount, paid_date, transaction_id
    ) VALUES (
      v_req.applicant_id, v_final_fy, NULL, true, v_final_amount, v_final_date, v_tx_id
    );
  END IF;

  -- 6. 申請を更新
  UPDATE public.requests
  SET
    amount = v_final_amount,
    occurred_date = v_final_date,
    fiscal_year = v_final_fy,
    category_id = v_final_category_id,
    fund_id = v_final_fund_id,
    status = 'approved',
    approver_id = v_actor.id,
    approved_at = now(),
    approver_comment = p_comment,
    bank_verified = true,
    is_self_approval = v_is_self,
    updated_at = now()
  WHERE id = p_request_id;

  -- 操作履歴を保存
  INSERT INTO public.audit_logs (
    actor_id, actor_name, action, target_type, target_id,
    before_data, after_data, is_self_approval
  ) VALUES (
    v_actor.id, v_actor.name, 'request.approve', 'request', p_request_id::text,
    jsonb_build_object('amount', v_req.amount, 'occurred_date', v_req.occurred_date, 'category_id', v_req.category_id, 'fund_id', v_req.fund_id, 'status', v_req.status),
    jsonb_build_object('amount', v_final_amount, 'occurred_date', v_final_date, 'category_id', v_final_category_id, 'fund_id', v_final_fund_id, 'status', 'approved', 'transaction_id', v_tx_id, 'bank_verified', true),
    v_is_self
  );

  RETURN jsonb_build_object('transaction_id', v_tx_id, 'is_self_approval', v_is_self);
END;
$$;

-- 承認取り消し（取引と納入記録をまとめて無効化・物理削除しない）
CREATE OR REPLACE FUNCTION public.cancel_request_approval(
  p_request_id uuid,
  p_actor_id uuid,
  p_reason text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.members%ROWTYPE;
  v_req public.requests%ROWTYPE;
  v_allowed boolean;
BEGIN
  SELECT * INTO v_actor FROM public.members WHERE id = p_actor_id AND status = 'active';
  SELECT allowed INTO v_allowed FROM public.role_permissions WHERE role = v_actor.role AND operation = 'approve_requests';
  IF NOT COALESCE(v_allowed, false) THEN
    RAISE EXCEPTION '承認取り消し権限がありません';
  END IF;

  SELECT * INTO v_req FROM public.requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_req.status <> 'approved' THEN
    RAISE EXCEPTION '承認済みの申請のみ取り消しできます';
  END IF;

  UPDATE public.transactions
  SET cancelled_at = now(), cancelled_by = v_actor.id, cancel_reason = p_reason, updated_at = now()
  WHERE request_id = p_request_id AND cancelled_at IS NULL;

  UPDATE public.dues_payments
  SET cancelled_at = now()
  WHERE transaction_id IN (SELECT id FROM public.transactions WHERE request_id = p_request_id)
    AND cancelled_at IS NULL;

  UPDATE public.requests
  SET status = 'cancelled', approver_comment = COALESCE(p_reason, approver_comment), updated_at = now()
  WHERE id = p_request_id;

  INSERT INTO public.audit_logs (
    actor_id, actor_name, action, target_type, target_id,
    before_data, after_data, is_self_approval
  ) VALUES (
    v_actor.id, v_actor.name, 'request.cancel_approval', 'request', p_request_id::text,
    jsonb_build_object('status', 'approved'),
    jsonb_build_object('status', 'cancelled', 'reason', p_reason),
    (v_actor.id = v_req.applicant_id)
  );
END;
$$;

-- 安全策: 会計0名・会計/会計補佐0名・管理者0名を防ぐトリガー
CREATE OR REPLACE FUNCTION public.enforce_minimum_authorities()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_kaikei_count integer;
  v_approver_count integer;
  v_admin_count integer;
BEGIN
  SELECT COUNT(*) INTO v_kaikei_count FROM public.members WHERE status = 'active' AND role = '会計';
  IF v_kaikei_count = 0 THEN
    RAISE EXCEPTION '会計が0名になる変更はできません';
  END IF;

  SELECT COUNT(*) INTO v_approver_count FROM public.members WHERE status = 'active' AND role IN ('会計', '会計補佐');
  IF v_approver_count = 0 THEN
    RAISE EXCEPTION '会計・会計補佐が0名になる変更はできません';
  END IF;

  SELECT COUNT(*) INTO v_admin_count FROM public.members WHERE status = 'active' AND is_admin = true;
  IF v_admin_count = 0 THEN
    RAISE EXCEPTION '管理者が0名になる変更はできません';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_minimum_authorities ON public.members;
CREATE CONSTRAINT TRIGGER trg_enforce_minimum_authorities
AFTER UPDATE OR DELETE ON public.members
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.enforce_minimum_authorities();
