"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, Copy, Landmark } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { REFUND_METHOD_LABELS, REFUND_STATUS_LABELS } from "@/lib/constants";
import { formatYen, getTodayIso } from "@/lib/domain/fiscal";
import type { RefundMethod, RefundStatus } from "@/lib/types";

interface RefundTx {
  id: string;
  transaction_date: string;
  fund_name: string;
  category_name: string;
  counterparty: string;
  member_name?: string | null;
  amount: number;
  refund_status: RefundStatus;
  refund_date: string | null;
  refund_method: RefundMethod | null;
  preferred_refund_method?: RefundMethod | null;
  applicant_bank_account_info?: string | null;
  memo: string;
}

export default function RefundsPage() {
  const { refresh } = useAuth();
  const [filter, setFilter] = useState<"pending_refund" | "refunded">("pending_refund");
  const [items, setItems] = useState<RefundTx[]>([]);
  const [refundDate, setRefundDate] = useState(getTodayIso());
  const [refundMethod, setRefundMethod] = useState<"auto" | RefundMethod>("auto");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/transactions?refundStatus=${filter}&fiscalYear=all`);
    if (res.ok) {
      const d = await res.json();
      setItems(d.transactions ?? []);
    }
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  const updateStatus = async (item: RefundTx, status: RefundStatus) => {
    setMsg("");
    const effectiveMethod: RefundMethod =
      refundMethod === "auto"
        ? item.preferred_refund_method || item.refund_method || "bank_transfer"
        : refundMethod;
    const body: Record<string, unknown> = { refund_status: status };
    if (status === "refunded") {
      body.refund_date = refundDate;
      body.refund_method = effectiveMethod;
    }
    const res = await fetch(`/api/transactions/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      setMsg(
        status === "refunded"
          ? `返金済みに更新しました（${REFUND_METHOD_LABELS[effectiveMethod]} / ${refundDate}）`
          : "ステータスを「対応中」に更新しました"
      );
      await refresh();
      await load();
    }
  };

  const totalAmount = items.reduce((s, i) => s + i.amount, 0);

  return (
    <AppShell
      title="返金管理（立替精算）"
      subtitle="未返金・対応中の立替精算一覧と返金済みへの更新（現金手渡し時は「現金」と記録するのみで現金残高管理は行いません）"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex gap-2">
            <button
              onClick={() => setFilter("pending_refund")}
              className={`rounded-lg px-4 py-2 text-xs font-bold ${
                filter === "pending_refund" ? "bg-[#ffc6c1] text-[#4a1d1f]" : "border border-slate-200 text-slate-600"
              }`}
            >
              未返金・対応中
            </button>
            <button
              onClick={() => setFilter("refunded")}
              className={`rounded-lg px-4 py-2 text-xs font-bold ${
                filter === "refunded" ? "bg-[#ffc6c1] text-[#4a1d1f]" : "border border-slate-200 text-slate-600"
              }`}
            >
              返金済み履歴
            </button>
          </div>

          {filter === "pending_refund" && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-600">返金日:</span>
                <input
                  type="date"
                  value={refundDate}
                  onChange={(e) => setRefundDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-600">返金方法:</span>
                <select
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value as "auto" | RefundMethod)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold"
                >
                  <option value="auto">申請者の希望通り（未指定時は振込）</option>
                  <option value="bank_transfer">振込で記録</option>
                  <option value="cash">現金で記録</option>
                </select>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs flex items-center justify-between">
          <span>該当件数: <strong>{items.length} 件</strong></span>
          <span>合計金額: <strong className="text-base tabular-nums">{formatYen(totalAmount)}</strong></span>
        </div>

        {msg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
            {msg}
          </div>
        )}

        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <table className="w-full min-w-[960px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-2.5">支払日</th>
                <th className="px-4 py-2.5">立替者</th>
                <th className="px-4 py-2.5">返金方法 / 振込先口座情報</th>
                <th className="px-4 py-2.5">会計区分 / カテゴリ</th>
                <th className="px-4 py-2.5">内容・備考</th>
                <th className="px-4 py-2.5 text-right">金額</th>
                <th className="px-4 py-2.5">状態</th>
                <th className="px-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    該当する立替精算はありません
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const desiredMethod = item.preferred_refund_method || item.refund_method;
                  return (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap">{item.transaction_date}</td>
                    <td className="px-4 py-3 font-bold text-slate-900 whitespace-nowrap">
                      {item.counterparty}
                      {item.member_name && item.member_name !== item.counterparty && (
                        <div className="text-[10px] font-normal text-slate-500">申請者: {item.member_name}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {desiredMethod ? (
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              desiredMethod === "bank_transfer"
                                ? "bg-indigo-100 text-indigo-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {desiredMethod === "bank_transfer" ? "振込希望" : "現金手渡し"}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">方法未指定</span>
                        )}
                      </div>
                      {item.applicant_bank_account_info ? (
                        <div className="mt-1 flex items-start gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700">
                          <Landmark className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
                          <span className="whitespace-pre-wrap font-mono leading-snug">
                            {item.applicant_bank_account_info}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(item.applicant_bank_account_info || "");
                              setMsg(`${item.counterparty} さんの口座情報をコピーしました`);
                            }}
                            title="口座情報をコピー"
                            className="ml-auto shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 border border-slate-200 hover:bg-slate-100"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        </div>
                      ) : desiredMethod === "bank_transfer" ? (
                        <div className="mt-1 text-[10px] text-amber-700">口座情報未登録</div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      [{item.fund_name}] {item.category_name}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{item.memo}</td>
                    <td className="px-4 py-3 text-right font-bold whitespace-nowrap">{formatYen(item.amount)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          item.refund_status === "unrefunded"
                            ? "bg-rose-100 text-rose-800"
                            : item.refund_status === "in_progress"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {REFUND_STATUS_LABELS[item.refund_status]}
                      </span>
                      {item.refund_status === "refunded" && item.refund_method && (
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {REFUND_METHOD_LABELS[item.refund_method]} / {item.refund_date}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {item.refund_status !== "refunded" && (
                        <div className="inline-flex gap-1.5">
                          {item.refund_status === "unrefunded" && (
                            <button
                              onClick={() => updateStatus(item, "in_progress")}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              <Clock className="h-3 w-3" />
                              対応中
                            </button>
                          )}
                          <button
                            onClick={() => updateStatus(item, "refunded")}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            返金済みにする
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
