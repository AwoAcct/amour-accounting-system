"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { REFUND_METHOD_LABELS, REFUND_STATUS_LABELS } from "@/lib/constants";
import { formatYen, getTodayIso } from "@/lib/domain/fiscal";
import type { Category, FiscalYear, Fund, RefundMethod, RefundStatus, TransactionType } from "@/lib/types";

interface EnrichedTx {
  id: string;
  fiscal_year: number;
  transaction_date: string;
  type: TransactionType;
  category_id: string;
  category_name: string;
  fund_id: string;
  fund_name: string;
  counterparty: string;
  amount: number;
  refund_status: RefundStatus;
  refund_date: string | null;
  refund_method: RefundMethod | null;
  bank_verified: boolean;
  memo: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
}

export default function TransactionsPage() {
  const { session } = useAuth();
  const canCreate = Boolean(
    session?.permissions.manage_transactions || session?.permissions.manage_past_years
  );
  const canEdit = Boolean(session?.permissions.manage_transactions);

  const [txs, setTxs] = useState<EnrichedTx[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [funds, setFunds] = useState<Fund[]>([]);
  const [fiscalYears, setFiscalYears] = useState<FiscalYear[]>([]);

  const [fyFilter, setFyFilter] = useState<string>("2026");
  const [fundFilter, setFundFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [includeCancelled, setIncludeCancelled] = useState<boolean>(false);

  // Manual entry form
  const [showAdd, setShowAdd] = useState(false);
  const [txDate, setTxDate] = useState(getTodayIso());
  const [txType, setTxType] = useState<TransactionType>("income");
  const [txFundId, setTxFundId] = useState("");
  const [txCategoryId, setTxCategoryId] = useState("");
  const [txCounterparty, setTxCounterparty] = useState("");
  const [txAmount, setTxAmount] = useState("");
  const [txRefundStatus, setTxRefundStatus] = useState<RefundStatus>("direct_payment");
  const [txBankVerified, setTxBankVerified] = useState(true);
  const [txMemo, setTxMemo] = useState("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    const qs = new URLSearchParams({
      fiscalYear: fyFilter,
      fundId: fundFilter,
      type: typeFilter,
      includeCancelled: includeCancelled ? "1" : "0",
    });
    const res = await fetch(`/api/transactions?${qs.toString()}`);
    if (res.ok) {
      const d = await res.json();
      setTxs(d.transactions ?? []);
      setCategories(d.categories ?? []);
      setFunds(d.funds ?? []);
      setFiscalYears(d.fiscalYears ?? []);
      if (!txFundId && d.funds?.[0]) setTxFundId(d.funds[0].id);
    } else {
      const d = await res.json().catch(() => ({}));
      setMsg({ type: "err", text: d.error || "取引一覧を読み込めませんでした" });
    }
  }, [fyFilter, fundFilter, typeFilter, includeCancelled, txFundId]);

  useEffect(() => {
    load();
  }, [load]);

  const selectableCategories = useMemo(() => {
    const list = categories.filter(
      (c) => c.fund_id === txFundId && c.type === txType && c.is_active && c.system_key !== "carryover"
    );
    const parentIds = new Set(list.filter((c) => c.parent_id).map((c) => c.parent_id!));
    const parentNames = new Map(list.filter((c) => !c.parent_id).map((c) => [c.id, c.name]));
    return list
      .filter((c) => !parentIds.has(c.id))
      .map((c) => ({
        id: c.id,
        label: c.parent_id ? `${parentNames.get(c.parent_id) ?? ""} / ${c.name}` : c.name,
      }));
  }, [categories, txFundId, txType]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transaction_date: txDate,
        type: txType,
        fund_id: txFundId,
        category_id: txCategoryId,
        counterparty: txCounterparty,
        amount: Number(txAmount),
        refund_status: txType === "income" ? "not_needed" : txRefundStatus,
        bank_verified: txBankVerified,
        memo: txMemo,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "登録に失敗しました" });
      return;
    }
    setShowAdd(false);
    setTxCounterparty("");
    setTxAmount("");
    setTxMemo("");
    setMsg({ type: "ok", text: "取引を登録しました（日付から年度・月を自動判定しました）" });
    await load();
  };

  const handleCancelTx = async (tx: EnrichedTx) => {
    const reason = prompt(`取引「${tx.counterparty} ${formatYen(tx.amount)}」を取り消します。理由を入力してください（物理削除されず履歴に残ります）:`);
    if (reason === null) return;
    const res = await fetch(`/api/transactions/${tx.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cancel: true, cancel_reason: reason || "手動取消" }),
    });
    if (res.ok) {
      setMsg({ type: "ok", text: "取引を無効化しました" });
      await load();
    } else {
      const d = await res.json();
      setMsg({ type: "err", text: d.error || "取消に失敗しました" });
    }
  };

  return (
    <AppShell
      title="取引一覧（収入・支出）"
      subtitle={
        canCreate || canEdit
          ? "団員以外からの入金（協賛金・HoG参加費等）や過去取引の手入力・修正・取消"
          : "収入・支出の取引明細の閲覧（閲覧専用）"
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={fyFilter}
              onChange={(e) => setFyFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold"
            >
              <option value="all">全年度</option>
              {fiscalYears.map((fy) => (
                <option key={fy.year} value={String(fy.year)}>
                  {fy.year}年度
                </option>
              ))}
            </select>
            <select
              value={fundFilter}
              onChange={(e) => setFundFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5"
            >
              <option value="all">全会計区分</option>
              {funds.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5"
            >
              <option value="all">収入・支出すべて</option>
              <option value="income">収入のみ</option>
              <option value="expense">支出のみ</option>
            </select>
            <label className="flex cursor-pointer items-center gap-1.5 px-2">
              <input
                type="checkbox"
                checked={includeCancelled}
                onChange={(e) => setIncludeCancelled(e.target.checked)}
              />
              取消済みも表示
            </label>
          </div>
          {canCreate && (
            <button
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#ffc6c1] px-3.5 py-2 font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
            >
              <Plus className="h-4 w-4" />
              取引を直接登録（手入力）
            </button>
          )}
        </div>

        {msg && (
          <div
            className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${
              msg.type === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"
            }`}
          >
            {msg.text}
          </div>
        )}

        {/* 手入力登録フォーム */}
        {canCreate && showAdd && (
          <form
            onSubmit={handleCreate}
            className="space-y-4 rounded-2xl border border-[#f2ada6] bg-white p-5 shadow-xs"
          >
            <div className="text-sm font-bold text-[#4a1d1f]">
              取引の直接登録（2026年度など過去日付も日付から年度を自動判定します）
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">日付</label>
                <input
                  type="date"
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">種別</label>
                <select
                  value={txType}
                  onChange={(e) => {
                    setTxType(e.target.value as TransactionType);
                    setTxCategoryId("");
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="income">収入</option>
                  <option value="expense">支出</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">会計区分</label>
                <select
                  value={txFundId}
                  onChange={(e) => {
                    setTxFundId(e.target.value);
                    setTxCategoryId("");
                  }}
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  {funds.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">カテゴリ</label>
                <select
                  value={txCategoryId}
                  onChange={(e) => setTxCategoryId(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="">選択してください</option>
                  {selectableCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">金額（円）</label>
                <input
                  type="number"
                  min={1}
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">関係者（入金元・支払先）</label>
                <input
                  type="text"
                  value={txCounterparty}
                  onChange={(e) => setTxCounterparty(e.target.value)}
                  required
                  placeholder="例: HoG参加団体 / 市民文化会館"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              {txType === "expense" && (
                <div>
                  <label className="mb-1 block text-xs font-semibold">返金ステータス</label>
                  <select
                    value={txRefundStatus}
                    onChange={(e) => setTxRefundStatus(e.target.value as RefundStatus)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  >
                    <option value="direct_payment">直接支払い</option>
                    <option value="unrefunded">未返金（立替）</option>
                    <option value="refunded">返金済み</option>
                  </select>
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold">備考（報告書の備考候補になります）</label>
                <input
                  type="text"
                  value={txMemo}
                  onChange={(e) => setTxMemo(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={txBankVerified}
                onChange={(e) => setTxBankVerified(e.target.checked)}
              />
              口座確認済み
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-xs"
              >
                閉じる
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#ffc6c1] px-5 py-1.5 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
              >
                記帳する
              </button>
            </div>
          </form>
        )}

        {/* 取引テーブル */}
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <table className="w-full min-w-[950px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-3 py-2.5">日付</th>
                <th className="px-3 py-2.5">区分</th>
                <th className="px-3 py-2.5">種別</th>
                <th className="px-3 py-2.5">カテゴリ</th>
                <th className="px-3 py-2.5">関係者</th>
                <th className="px-3 py-2.5 text-right">金額</th>
                <th className="px-3 py-2.5">返金状況</th>
                <th className="px-3 py-2.5">備考</th>
                {canEdit && <th className="px-3 py-2.5 text-right">操作</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {txs.map((t) => (
                <tr key={t.id} className={t.cancelled_at ? "bg-slate-50 text-slate-400 line-through" : "hover:bg-slate-50"}>
                  <td className="px-3 py-2.5 whitespace-nowrap">{t.transaction_date}</td>
                  <td className="px-3 py-2.5">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                      {t.fund_name}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        t.type === "income" ? "bg-blue-100 text-blue-800" : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {t.type === "income" ? "収入" : "支出"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">{t.category_name}</td>
                  <td className="px-3 py-2.5 font-medium">{t.counterparty}</td>
                  <td className="px-3 py-2.5 text-right font-bold">{formatYen(t.amount)}</td>
                  <td className="px-3 py-2.5">
                    <span>{REFUND_STATUS_LABELS[t.refund_status]}</span>
                    {t.refund_method && (
                      <span className="ml-1 text-[10px] text-slate-500">
                        ({REFUND_METHOD_LABELS[t.refund_method]} {t.refund_date})
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{t.memo}</td>
                  {canEdit && (
                    <td className="px-3 py-2.5 text-right">
                      {!t.cancelled_at && (
                        <button
                          onClick={() => handleCancelTx(t)}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-50"
                          title="取引を無効化"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          取消
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
