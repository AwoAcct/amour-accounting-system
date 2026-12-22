"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileImage,
  ShieldAlert,
  Undo2,
  X,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { REFUND_METHOD_LABELS, REQUEST_STATUS_LABELS, REQUEST_TYPE_LABELS } from "@/lib/constants";
import { formatYen } from "@/lib/domain/fiscal";
import type { Category, Fund, RefundMethod, RequestStatus, RequestType } from "@/lib/types";

interface EnrichedRequest {
  id: string;
  request_type: RequestType;
  applicant_id: string;
  applicant_name: string;
  applicant_part: string;
  applicant_bank_account_info?: string | null;
  occurred_date: string;
  fiscal_year: number;
  amount: number;
  expected_amount: number | null;
  category_id: string | null;
  category_name: string;
  fund_id: string;
  fund_name: string;
  target_months: string[];
  include_entrance_fee?: boolean;
  entrance_fee_amount?: number;
  preferred_refund_method?: RefundMethod | null;
  bank_account_info?: string | null;
  counterparty: string;
  description: string;
  status: RequestStatus;
  approver_name: string | null;
  approved_at: string | null;
  approver_comment: string | null;
  bank_verified: boolean;
  is_self_approval: boolean;
  attachments: Array<{ id: string; file_name: string; mime_type: string; signed_url: string }>;
  duplicate_paid_months: string[];
  dues_allocation_preview?: {
    entranceAmount: number;
    duesAmount: number;
    allocations: Array<{
      month: string;
      fiscal_year: number;
      amount: number;
      status: "在団" | "休団" | null;
      becomesFullyPaid: boolean;
    }>;
  } | null;
  amount_mismatch: boolean;
}

export default function ApprovalsPage() {
  const { session, refresh } = useAuth();
  const [tab, setTab] = useState<"pending" | "all">("pending");
  const [requests, setRequests] = useState<EnrichedRequest[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [funds, setFunds] = useState<Fund[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(false);

  // Approval edit form state
  const [editAmount, setEditAmount] = useState<string>("");
  const [editDate, setEditDate] = useState<string>("");
  const [editFundId, setEditFundId] = useState<string>("");
  const [editCategoryId, setEditCategoryId] = useState<string>("");
  const [bankVerified, setBankVerified] = useState<boolean>(false);
  const [comment, setComment] = useState<string>("");
  const [rejectReason, setRejectReason] = useState<string>("");
  const [cancelReason, setCancelReason] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/requests?scope=all&status=${tab === "pending" ? "pending" : "all"}`);
    if (res.ok) {
      const d = await res.json();
      const list: EnrichedRequest[] = d.requests ?? [];
      setRequests(list);
      setCategories(d.categories ?? []);
      setFunds(d.funds ?? []);
      if (list.length > 0 && (!selectedId || !list.some((r) => r.id === selectedId))) {
        selectItem(list[0], false);
      } else if (list.length === 0) {
        setSelectedId(null);
        setMobileDetailOpen(false);
      }
    }
  }, [tab, selectedId]);

  const selectItem = (r: EnrichedRequest, openModal = true) => {
    setSelectedId(r.id);
    setEditAmount(String(r.amount));
    setEditDate(r.occurred_date);
    setEditFundId(r.fund_id);
    setEditCategoryId(r.category_id ?? "");
    setBankVerified(false);
    setComment("");
    setRejectReason("");
    setCancelReason("");
    setFeedback(null);
    if (openModal) {
      setMobileDetailOpen(true);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileDetailOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selected = requests.find((r) => r.id === selectedId) ?? null;

  const handleApprove = async () => {
    if (!selected) return;
    setBusy(true);
    setFeedback(null);
    const res = await fetch(`/api/requests/${selected.id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bank_verified: bankVerified,
        amount: Number(editAmount),
        occurred_date: editDate,
        fund_id: editFundId,
        category_id: editCategoryId || undefined,
        comment,
      }),
    });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) {
      setFeedback({ type: "err", text: d.error || "承認に失敗しました" });
      return;
    }
    setFeedback({
      type: "ok",
      text: `承認・自動記帳が完了しました${d.isSelfApproval ? "（本人承認として履歴に記録）" : ""}`,
    });
    setMobileDetailOpen(false);
    await refresh();
    await load();
  };

  const handleReject = async () => {
    if (!selected) return;
    setBusy(true);
    setFeedback(null);
    const res = await fetch(`/api/requests/${selected.id}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: rejectReason }),
    });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) {
      setFeedback({ type: "err", text: d.error || "差戻しに失敗しました" });
      return;
    }
    setFeedback({ type: "ok", text: "申請を差し戻しました" });
    setMobileDetailOpen(false);
    await refresh();
    await load();
  };

  const handleCancelApproval = async () => {
    if (!selected) return;
    if (!confirm("承認を取り消しますか？連動する取引と団費納入記録が無効化されます（履歴は残ります）。")) return;
    setBusy(true);
    setFeedback(null);
    const res = await fetch(`/api/requests/${selected.id}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: cancelReason || "誤承認のため取り消し" }),
    });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) {
      setFeedback({ type: "err", text: d.error || "取り消しに失敗しました" });
      return;
    }
    setFeedback({ type: "ok", text: "承認を取り消しました（取引・納入記録を無効化）" });
    setMobileDetailOpen(false);
    await refresh();
    await load();
  };

  const isSelf = Boolean(selected && session && selected.applicant_id === session.member.id);

  // Categories matching current fund & type
  const categoryOptions = (() => {
    if (!selected) return [];
    const neededType =
      selected.request_type === "reimbursement" ||
      selected.request_type === "transport_fee" ||
      selected.request_type === "direct_payment"
        ? "expense"
        : "income";
    const list = categories.filter((c) => c.fund_id === editFundId && c.type === neededType && c.is_active);
    const parentIds = new Set(list.filter((c) => c.parent_id).map((c) => c.parent_id!));
    const parentNames = new Map(list.filter((c) => !c.parent_id).map((c) => [c.id, c.name]));
    return list
      .filter((c) => !parentIds.has(c.id))
      .map((c) => ({
        id: c.id,
        label: c.parent_id ? `${parentNames.get(c.parent_id) ?? ""} / ${c.name}` : c.name,
      }));
  })();

  return (
    <AppShell
      title="承認待ち一覧・承認詳細"
      subtitle="口座アプリで入出金を目視照合し、「口座確認済み」にチェックして承認（1回の処理で自動記帳）"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <button
            onClick={() => {
              setTab("pending");
              setMobileDetailOpen(false);
            }}
            className={`rounded-lg px-4 py-2 text-xs font-bold ${
              tab === "pending" ? "bg-[#ffc6c1] text-[#4a1d1f]" : "bg-white text-slate-600 border border-slate-200"
            }`}
          >
            承認待ちのみ
          </button>
          <button
            onClick={() => {
              setTab("all");
              setMobileDetailOpen(false);
            }}
            className={`rounded-lg px-4 py-2 text-xs font-bold ${
              tab === "all" ? "bg-[#ffc6c1] text-[#4a1d1f]" : "bg-white text-slate-600 border border-slate-200"
            }`}
          >
            処理済みを含むすべて
          </button>
        </div>
        <span className="text-[11px] text-slate-500 lg:hidden">
          申請をタップすると承認画面が開きます
        </span>
      </div>

      {feedback && !mobileDetailOpen && (
        <div
          className={`mb-4 rounded-xl px-4 py-2.5 text-xs font-semibold ${
            feedback.type === "ok"
              ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 左ペイン：申請リスト */}
        <div className="space-y-2 lg:col-span-5">
          {requests.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-400">
              対象の申請はありません
            </div>
          ) : (
            requests.map((r) => (
              <button
                key={r.id}
                onClick={() => selectItem(r, true)}
                className={`w-full rounded-xl border p-3.5 text-left transition active:scale-[0.99] ${
                  selectedId === r.id
                    ? "border-[#f2ada6] bg-[#fff0ee] ring-2 ring-[#ffc6c1]/50"
                    : "border-slate-200 bg-white hover:border-[#f2ada6] hover:bg-[#fff9f8]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-bold text-slate-900">
                      {REQUEST_TYPE_LABELS[r.request_type]}
                    </span>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {r.applicant_name}（{r.applicant_part}） ・ {r.occurred_date}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <div className="text-sm font-bold text-slate-900 tabular-nums">
                        {formatYen(r.amount)}
                      </div>
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          r.status === "pending"
                            ? "bg-amber-100 text-amber-800"
                            : r.status === "approved"
                              ? "bg-emerald-100 text-emerald-800"
                              : r.status === "rejected"
                                ? "bg-rose-100 text-rose-800"
                                : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {REQUEST_STATUS_LABELS[r.status]}
                      </span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-400 lg:hidden" />
                  </div>
                </div>
                {(r.amount_mismatch || r.duplicate_paid_months.length > 0) && r.status === "pending" && (
                  <div className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {r.duplicate_paid_months.length > 0
                      ? `納入済み月の重複あり (${r.duplicate_paid_months.join(", ")})`
                      : `請求額と不一致（想定: ${formatYen(r.expected_amount ?? 0)}）`}
                  </div>
                )}
              </button>
            ))
          )}
        </div>

        {/* 右ペイン：デスクトップ表示（lg以上） または モバイル・狭いウィンドウ用モーダル */}
        <div
          className={
            mobileDetailOpen
              ? "fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4 lg:static lg:z-auto lg:col-span-7 lg:block lg:bg-transparent lg:p-0"
              : "hidden lg:col-span-7 lg:block"
          }
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileDetailOpen(false);
          }}
        >
          {!selected ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-400">
              左の一覧から申請を選択してください
            </div>
          ) : (
            <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:max-w-2xl sm:rounded-2xl lg:max-h-none lg:max-w-none lg:overflow-visible lg:shadow-2xs">
              {/* モバイル／狭いウィンドウ用スティッキーヘッダー */}
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#f2ada6] bg-[#ffc6c1] px-4 py-3 text-[#4a1d1f] lg:hidden">
                <div className="text-sm font-bold">申請の確認・承認</div>
                <button
                  type="button"
                  onClick={() => setMobileDetailOpen(false)}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2.5 py-1 text-xs font-bold text-[#4a1d1f] hover:bg-white"
                >
                  <X className="h-4 w-4" />
                  閉じる
                </button>
              </div>
              <div className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <div className="text-base font-bold text-slate-900">
                    {REQUEST_TYPE_LABELS[selected.request_type]}
                  </div>
                  <div className="text-xs text-slate-500">
                    申請者: {selected.applicant_name}（{selected.applicant_part}） ／ 関係者: {selected.counterparty}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {selected.is_self_approval && (
                    <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-[11px] font-bold text-purple-800">
                      本人承認
                    </span>
                  )}
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                    {REQUEST_STATUS_LABELS[selected.status]}
                  </span>
                </div>
              </div>

              {/* 各種警告 */}
              {selected.status === "pending" && isSelf && (
                <div className="flex items-center gap-2 rounded-xl border border-purple-200 bg-purple-50 p-3 text-xs font-medium text-purple-900">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  あなた自身の申請です。承認は可能ですが、操作履歴に「本人承認」として記録されます。
                </div>
              )}

              {selected.status === "pending" && selected.amount_mismatch && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  申請金額（{formatYen(selected.amount)}）が、在籍期間から自動計算された請求額（
                  {formatYen(selected.expected_amount ?? 0)}）と異なります。内容を確認してください。
                </div>
              )}

              {selected.status === "pending" && selected.duplicate_paid_months.length > 0 && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                  <XCircle className="h-4 w-4 shrink-0" />
                  対象月（{selected.duplicate_paid_months.join(", ")}）はすでに納入済みです。二重計上防止のため承認できません。
                </div>
              )}

              {/* 内容・対象月・充当内訳・返金希望 */}
              <div className="rounded-xl bg-slate-50 p-3 text-xs space-y-1.5">
                {selected.target_months.length > 0 && (
                  <div>
                    <span className="font-semibold text-slate-500">対象月: </span>
                    <span className="font-bold text-slate-800">{selected.target_months.join(" / ")}</span>
                  </div>
                )}
                {selected.include_entrance_fee && (
                  <div className="rounded-lg border border-[#f2ada6] bg-[#fff0ee] px-2.5 py-1.5 text-[11px] font-semibold text-[#4a1d1f]">
                    入団費（{formatYen(selected.entrance_fee_amount ?? 1000)}）同時申請あり：承認時、帳簿は「入団金」と「団費」の2取引に分けて記録されます
                  </div>
                )}
                {selected.dues_allocation_preview && selected.status === "pending" && (
                  <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                    <div className="mb-1 text-[11px] font-bold text-slate-700">
                      承認時の充当予定（最も古い未納月から順に充当）
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selected.dues_allocation_preview.entranceAmount > 0 && (
                        <span className="rounded bg-[#fff0ee] px-2 py-0.5 text-[11px] font-semibold text-[#4a1d1f]">
                          入団金: {formatYen(selected.dues_allocation_preview.entranceAmount)}
                        </span>
                      )}
                      {selected.dues_allocation_preview.allocations.map((a) => (
                        <span
                          key={a.month}
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                            a.becomesFullyPaid
                              ? "bg-emerald-50 text-emerald-800"
                              : "bg-amber-50 text-amber-900"
                          }`}
                        >
                          {a.month}: {formatYen(a.amount)}
                          {a.becomesFullyPaid ? "（支払済）" : "（一部充当・未納継続）"}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {selected.preferred_refund_method && (
                  <div>
                    <span className="font-semibold text-slate-500">希望返金方法: </span>
                    <span className="rounded bg-white px-2 py-0.5 font-bold text-slate-800 border border-slate-200">
                      {selected.preferred_refund_method === "bank_transfer" ? "振込（手数料申請者負担）" : REFUND_METHOD_LABELS[selected.preferred_refund_method]}
                    </span>
                  </div>
                )}
                {selected.preferred_refund_method === "bank_transfer" && (
                  <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                    <span className="font-semibold text-slate-500">振込先口座: </span>
                    <span className="whitespace-pre-wrap font-mono text-slate-800">
                      {selected.bank_account_info || selected.applicant_bank_account_info || "（未登録）"}
                    </span>
                  </div>
                )}
                <div>
                  <span className="font-semibold text-slate-500">内容・備考: </span>
                  <span className="text-slate-800">{selected.description || "（記載なし）"}</span>
                </div>
              </div>

              {/* 領収書・振込明細プレビュー（署名付きURL） */}
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <FileImage className="h-4 w-4" />
                  添付書類（領収書・振込明細）
                </div>
                {selected.attachments.length === 0 ? (
                  <p className="text-xs text-slate-400">添付ファイルなし</p>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {selected.attachments.map((att) => (
                      <div key={att.id} className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
                        {att.mime_type.startsWith("image/") ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={att.signed_url}
                            alt={att.file_name}
                            className="max-h-56 w-full rounded object-contain bg-white"
                          />
                        ) : (
                          <div className="flex h-28 items-center justify-center text-xs text-slate-500">
                            {att.file_name}
                          </div>
                        )}
                        <a
                          href={att.signed_url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#b84a45] hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" />
                          別タブで開く（期限付きURL）
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 承認待ちの場合：修正フォーム＋口座確認チェック＋承認/差戻し */}
              {selected.status === "pending" && (
                <div className="space-y-4 border-t border-slate-200 pt-4">
                  <div className="text-xs font-bold text-slate-700">
                    承認前チェック・修正（修正前の値は操作履歴に保存されます）
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">金額（円）</label>
                      <input
                        type="number"
                        value={editAmount}
                        onChange={(e) => setEditAmount(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">日付</label>
                      <input
                        type="date"
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">会計区分</label>
                      <select
                        value={editFundId}
                        onChange={(e) => setEditFundId(e.target.value)}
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
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">カテゴリ</label>
                      <select
                        value={editCategoryId}
                        onChange={(e) => setEditCategoryId(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        <option value="">自動設定</option>
                        {categoryOptions.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">承認コメント（任意）</label>
                    <input
                      type="text"
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="例: 口座振込確認済み"
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>

                  <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border-2 border-emerald-200 bg-emerald-50/70 p-3">
                    <input
                      type="checkbox"
                      checked={bankVerified}
                      onChange={(e) => setBankVerified(e.target.checked)}
                      className="h-4 w-4 rounded accent-emerald-700"
                    />
                    <span className="text-xs font-bold text-emerald-900">
                      口座確認済み（銀行口座アプリで入出金の事実を目視確認しました）
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      disabled={busy || !bankVerified || selected.duplicate_paid_months.length > 0}
                      onClick={handleApprove}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      承認して自動記帳する
                    </button>

                    <div className="flex flex-1 items-center gap-2 min-w-[240px]">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="差戻し理由を入力..."
                        className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                      <button
                        disabled={busy || !rejectReason.trim()}
                        onClick={handleReject}
                        className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        差戻し
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* 承認済みの場合：承認取り消し（誤承認対応・履歴保持） */}
              {selected.status === "approved" && (
                <div className="space-y-3 border-t border-slate-200 pt-4">
                  <div className="text-xs text-slate-600">
                    承認者: <span className="font-semibold">{selected.approver_name}</span> ／ 承認日時:{" "}
                    {selected.approved_at ? new Date(selected.approved_at).toLocaleString("ja-JP") : "-"}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="承認取り消しの理由（任意）"
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <button
                      disabled={busy}
                      onClick={handleCancelApproval}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      承認取り消し（取引・納入記録を無効化）
                    </button>
                  </div>
                </div>
              )}

              {feedback && (
                <div
                  className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${
                    feedback.type === "ok"
                      ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  {feedback.text}
                </div>
              )}
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
