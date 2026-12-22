-- =============================================================================
-- 0008_partial_dues_combined_entrance_and_bank_info.sql
-- 1. 団費の部分納入・繰越充当（1ヶ月に対して複数の納入記録を合算可能にする）
-- 2. 団費と入団金の同時申請（帳簿上は団費・入団金の2取引に分けて記帳）
-- 3. 立替精算・運搬費の返金方法選択と団員アカウントへの口座情報紐付け
-- =============================================================================

-- 1. 団員アカウントに口座情報カラムを追加
ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS bank_account_info text;

-- 2. 申請テーブルに同時入団金・希望返金方法・口座情報カラムを追加
ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS include_entrance_fee boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS entrance_fee_amount integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS preferred_refund_method text
    CHECK (preferred_refund_method IS NULL OR preferred_refund_method IN ('bank_transfer', 'cash')),
  ADD COLUMN IF NOT EXISTS bank_account_info text;

-- 3. 団費納入記録の月単位ユニーク制約を解除（部分納入・複数回充当に対応）
DROP INDEX IF EXISTS public.uq_dues_payments_active_month;
CREATE INDEX IF NOT EXISTS idx_dues_payments_member_month
  ON public.dues_payments(member_id, fiscal_year, target_month)
  WHERE cancelled_at IS NULL AND is_entrance_fee = false;

-- 4. 承認処理 RPC の更新（団費＋入団金の分割記帳・繰越充当明細・希望返金方法反映に対応）
DROP FUNCTION IF EXISTS public.approve_request(uuid, uuid, boolean, integer, date, uuid, uuid, text);

CREATE OR REPLACE FUNCTION public.approve_request(
  p_request_id uuid,
  p_actor_id uuid,
  p_bank_verified boolean,
  p_override_amount integer DEFAULT NULL,
  p_override_date date DEFAULT NULL,
  p_override_category_id uuid DEFAULT NULL,
  p_override_fund_id uuid DEFAULT NULL,
  p_comment text DEFAULT NULL,
  p_dues_allocations jsonb DEFAULT NULL,
  p_entrance_amount integer DEFAULT NULL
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
  v_entrance_category_id uuid;
  v_final_fund_id uuid;
  v_tx_type text;
  v_refund_status text;
  v_refund_method text;
  v_tx_id uuid;
  v_entrance_tx_id uuid;
  v_is_self boolean;
  v_month_str text;
  v_month_fy integer;
  v_per_month_amount integer;
  v_remaining integer;
  v_idx integer;
  v_month_count integer;
  v_allowed boolean;
  v_entrance_portion integer;
  v_dues_portion integer;
  v_alloc jsonb;
  v_alloc_amount integer;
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

  v_refund_method := NULL;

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
    v_refund_method := v_req.preferred_refund_method;
  ELSIF v_req.request_type = 'transport_fee' THEN
    v_tx_type := 'expense';
    v_refund_status := 'unrefunded';
    v_refund_method := v_req.preferred_refund_method;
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

  -- 3. 団費支払い（入団金同時申請を含む）
  IF v_req.request_type = 'dues_payment' THEN
    v_entrance_portion := 0;
    IF COALESCE(v_req.include_entrance_fee, false) THEN
      v_entrance_portion := LEAST(v_final_amount, GREATEST(0, COALESCE(p_entrance_amount, v_req.entrance_fee_amount, 0)));
    END IF;
    v_dues_portion := v_final_amount - v_entrance_portion;

    -- 3a. 入団金分の取引・納入記録を別カテゴリ（入団金）で作成
    IF v_entrance_portion > 0 THEN
      IF EXISTS (
        SELECT 1 FROM public.dues_payments
        WHERE member_id = v_req.applicant_id
          AND is_entrance_fee = true
          AND cancelled_at IS NULL
      ) THEN
        RAISE EXCEPTION 'この団員の入団費はすでに納入済みです';
      END IF;

      SELECT id INTO v_entrance_category_id
      FROM public.categories
      WHERE system_key = 'entrance_fee' AND fund_id = v_final_fund_id
      LIMIT 1;

      IF v_entrance_category_id IS NULL THEN
        RAISE EXCEPTION '入団金カテゴリが見つかりません';
      END IF;

      INSERT INTO public.transactions (
        fiscal_year, transaction_date, month, type, category_id, fund_id,
        counterparty, member_id, amount, refund_status, bank_verified,
        memo, request_id, created_by
      ) VALUES (
        v_final_fy, v_final_date, v_final_month, 'income', v_entrance_category_id, v_final_fund_id,
        v_req.counterparty, v_req.applicant_id, v_entrance_portion, 'not_needed', true,
        CASE WHEN COALESCE(v_req.description, '') <> '' THEN '入団費（団費と同時申請） / ' || v_req.description ELSE '入団費（団費と同時申請）' END,
        v_req.id, v_actor.id
      ) RETURNING id INTO v_entrance_tx_id;

      INSERT INTO public.dues_payments (
        member_id, fiscal_year, target_month, is_entrance_fee, amount, paid_date, transaction_id
      ) VALUES (
        v_req.applicant_id, v_final_fy, NULL, true, v_entrance_portion, v_final_date, v_entrance_tx_id
      );

      v_tx_id := v_entrance_tx_id;
    END IF;

    -- 3b. 団費分の取引・納入記録を団費カテゴリで作成（部分納入・繰越充当対応）
    IF v_dues_portion > 0 THEN
      INSERT INTO public.transactions (
        fiscal_year, transaction_date, month, type, category_id, fund_id,
        counterparty, member_id, amount, refund_status, bank_verified,
        memo, request_id, created_by
      ) VALUES (
        v_final_fy, v_final_date, v_final_month, 'income', v_final_category_id, v_final_fund_id,
        v_req.counterparty, v_req.applicant_id, v_dues_portion, 'not_needed', true,
        v_req.description, v_req.id, v_actor.id
      ) RETURNING id INTO v_tx_id;

      IF p_dues_allocations IS NOT NULL AND jsonb_typeof(p_dues_allocations) = 'array' AND jsonb_array_length(p_dues_allocations) > 0 THEN
        FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_dues_allocations) LOOP
          v_month_str := v_alloc->>'month';
          v_alloc_amount := (v_alloc->>'amount')::integer;
          IF v_alloc_amount > 0 THEN
            v_month_fy := COALESCE((v_alloc->>'fiscal_year')::integer, public.get_fiscal_year((v_month_str || '-01')::date));
            -- 年度をまたぐ余剰充当で翌年度枠が未作成の場合、自動で年度（申請受付: 停止中）と料金設定を作成
            INSERT INTO public.fiscal_years (year, start_date, end_date, status, accepting_requests)
            VALUES (
              v_month_fy,
              make_date(v_month_fy, 4, 1),
              make_date(v_month_fy + 1, 3, 31),
              'open',
              false
            )
            ON CONFLICT (year) DO NOTHING;

            INSERT INTO public.fee_plans (
              fiscal_year, adult_fee, university_fee, high_school_fee,
              adult_rental_fee, university_rental_fee, high_school_rental_fee,
              leave_fee, entrance_fee
            )
            SELECT
              v_month_fy, adult_fee, university_fee, high_school_fee,
              adult_rental_fee, university_rental_fee, high_school_rental_fee,
              leave_fee, entrance_fee
            FROM public.fee_plans
            WHERE fiscal_year < v_month_fy
            ORDER BY fiscal_year DESC
            LIMIT 1
            ON CONFLICT (fiscal_year) DO NOTHING;

            INSERT INTO public.dues_payments (
              member_id, fiscal_year, target_month, is_entrance_fee, amount, paid_date, transaction_id
            ) VALUES (
              v_req.applicant_id, v_month_fy, v_month_str, false, v_alloc_amount, v_final_date, v_tx_id
            );
          END IF;
        END LOOP;
      ELSE
        v_month_count := COALESCE(array_length(v_req.target_months, 1), 0);
        IF v_month_count = 0 THEN
          RAISE EXCEPTION '団費の対象月が指定されていません';
        END IF;
        v_per_month_amount := v_dues_portion / v_month_count;
        v_remaining := v_dues_portion - (v_per_month_amount * v_month_count);
        v_idx := 0;
        FOREACH v_month_str IN ARRAY v_req.target_months LOOP
          v_idx := v_idx + 1;
          v_month_fy := public.get_fiscal_year((v_month_str || '-01')::date);
          INSERT INTO public.fiscal_years (year, start_date, end_date, status, accepting_requests)
          VALUES (
            v_month_fy,
            make_date(v_month_fy, 4, 1),
            make_date(v_month_fy + 1, 3, 31),
            'open',
            false
          )
          ON CONFLICT (year) DO NOTHING;

          INSERT INTO public.dues_payments (
            member_id, fiscal_year, target_month, is_entrance_fee, amount, paid_date, transaction_id
          ) VALUES (
            v_req.applicant_id, v_month_fy, v_month_str, false,
            v_per_month_amount + CASE WHEN v_idx = v_month_count THEN v_remaining ELSE 0 END,
            v_final_date, v_tx_id
          );
        END LOOP;
      END IF;
    END IF;
  ELSE
    -- 4. 団費以外の通常取引を登録
    INSERT INTO public.transactions (
      fiscal_year, transaction_date, month, type, category_id, fund_id,
      counterparty, member_id, amount, refund_status, refund_method, bank_verified,
      memo, request_id, created_by
    ) VALUES (
      v_final_fy, v_final_date, v_final_month, v_tx_type, v_final_category_id, v_final_fund_id,
      v_req.counterparty, v_req.applicant_id, v_final_amount, v_refund_status, v_refund_method, true,
      v_req.description, v_req.id, v_actor.id
    ) RETURNING id INTO v_tx_id;

    IF v_req.request_type = 'entrance_fee' THEN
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
    jsonb_build_object('amount', v_final_amount, 'occurred_date', v_final_date, 'category_id', v_final_category_id, 'fund_id', v_final_fund_id, 'status', 'approved', 'transaction_id', v_tx_id, 'entrance_transaction_id', v_entrance_tx_id, 'bank_verified', true),
    v_is_self
  );

  RETURN jsonb_build_object(
    'transaction_id', v_tx_id,
    'entrance_transaction_id', v_entrance_tx_id,
    'is_self_approval', v_is_self
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.approve_request(uuid, uuid, boolean, integer, date, uuid, uuid, text, jsonb, integer) TO authenticated, service_role;
