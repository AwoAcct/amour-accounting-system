"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Calculator, Scale } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import type { BalancesSummary, IncomeExpenseSheet } from "@/lib/domain/financials";
import { FISCAL_MONTHS, formatReportAmount, formatYen, getTodayIso } from "@/lib/domain/fiscal";
import type { FiscalYear, Fund } from "@/lib/types";

interface FinancialsApiResponse {
  fiscalYears: FiscalYear[];
  funds: Fund[];
  balances: BalancesSummary;
  sheet: IncomeExpenseSheet;
  monthlyComparison: {
    selectedMonth: number;
    prevMonth: number | null;
    series: Array<{
      month: number;
      label: string;
      income: number;
      expense: number;
      net: number;
      cumulativeBalance: number;
      prevYearIncome: number;
      prevYearExpense: number;
    }>;
    summary: {
      currentIncome: number;
      prevMonthIncome: number;
      prevYearIncome: number;
      currentExpense: number;
      prevMonthExpense: number;
      prevYearExpense: number;
    };
    categoryDeltas: Array<{
      categoryId: string;
      type: "income" | "expense";
      label: string;
      currentVal: number;
      prevMonthVal: number;
      momDiff: number;
      prevYearVal: number;
      yoyDiff: number;
    }>;
  };
  yearlyComparison: {
    baseYear: number;
    compareYear: number;
    yearlyTotals: Array<{
      year: number;
      label: string;
      income: number;
      expense: number;
      endingBalance: number;
    }>;
    incomeComparison: Array<{
      categoryId: string;
      majorName: string;
      minorName: string | null;
      baseAmount: number;
      compareAmount: number;
      diff: number;
      rate: number | null;
    }>;
    expenseComparison: Array<{
      categoryId: string;
      majorName: string;
      minorName: string | null;
      baseAmount: number;
      compareAmount: number;
      diff: number;
      rate: number | null;
    }>;
  };
  adjustmentMeta: {
    cashShortageCategoryId: string | null;
    amourFundId: string | null;
  };
}

export default function FinancialsPage() {
  const { session } = useAuth();
  const [fiscalYear, setFiscalYear] = useState<number>(2026);
  const [compareYear, setCompareYear] = useState<number>(2025);
  const [fundFilter, setFundFilter] = useState<string>("all");
  const [selectedMonth, setSelectedMonth] = useState<number>(5);
  const [tab, setTab] = useState<"sheet" | "monthly" | "yearly">("sheet");
  const [data, setData] = useState<FinancialsApiResponse | null>(null);

  // 口座残高との照合（任意・第7章）
  const [bankBalanceInput, setBankBalanceInput] = useState<string>("");
  const [adjustMsg, setAdjustMsg] = useState<string>("");

  const load = useCallback(async () => {
    const qs = new URLSearchParams({
      fiscalYear: String(fiscalYear),
      compareYear: String(compareYear),
      fundId: fundFilter,
      month: String(selectedMonth),
    });
    const res = await fetch(`/api/financials?${qs.toString()}`);
    if (res.ok) {
      setData(await res.json());
    }
  }, [fiscalYear, compareYear, fundFilter, selectedMonth]);

  useEffect(() => {
    load();
  }, [load]);

  const parsedBankBalance = bankBalanceInput.trim() === "" ? null : Number(bankBalanceInput);
  const discrepancy =
    parsedBankBalance !== null && data ? parsedBankBalance - data.balances.combinedBalance : null;

  const postDiscrepancyAdjustment = async () => {
    if (!data || discrepancy === null || discrepancy === 0) return;
    if (!data.adjustmentMeta.cashShortageCategoryId || !data.adjustmentMeta.amourFundId) return;
    const absAmount = Math.abs(discrepancy);
    if (!confirm(`差額 ${formatYen(absAmount)} を調整取引（現金残高不足）として計上しますか？`)) return;

    const res = await fetch("/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transaction_date: getTodayIso(),
        type: discrepancy < 0 ? "expense" : "income",
        category_id: data.adjustmentMeta.cashShortageCategoryId,
        fund_id: data.adjustmentMeta.amourFundId,
        counterparty: "口座残高照合調整",
        amount: absAmount,
        refund_status: discrepancy < 0 ? "direct_payment" : "not_needed",
        bank_verified: true,
        memo: `口座残高照合による差異調整（口座: ${formatYen(parsedBankBalance!)} / 帳簿: ${formatYen(data.balances.combinedBalance)}）`,
      }),
    });
    if (res.ok) {
      setAdjustMsg("差異調整を記帳しました");
      setBankBalanceInput("");
      await load();
    }
  };

  return (
    <AppShell
      title="収支表・月別／年度別比較"
      subtitle="カテゴリ×月の収支表、予算対実績、単月収支、累積残高、Amour／HoG／合算の切替"
    >
      <div className="space-y-5">
        {/* 第7章: 画面上部に Amour残高・HoG残高・合算残高を並べて表示 */}
        {data && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            {data.balances.funds.map((f) => (
              <div key={f.fundId} className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                <div className="text-xs font-semibold text-slate-500">{f.name} 残高（{fiscalYear}年度）</div>
                <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                  {formatYen(f.balance)}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  繰越 {formatYen(f.carryover)} ／ 収 {formatYen(f.income)} ／ 支 {formatYen(f.expense)}
                </div>
              </div>
            ))}
            <div className="rounded-xl border border-[#f2ada6] bg-[#ffc6c1] p-4 text-[#4a1d1f] shadow-2xs">
              <div className="text-xs font-semibold text-[#7c3b3d]">合算残高（口座残高と一致）</div>
              <div className="mt-1 text-xl font-bold tabular-nums">
                {formatYen(data.balances.combinedBalance)}
              </div>
              <div className="mt-1 text-[11px] text-[#7c3b3d]">Amour + HoG 合計</div>
            </div>

            {/* 口座残高照合ミニカード */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Scale className="h-3.5 w-3.5 text-[#b84a45]" />
                口座残高との照合（任意）
              </div>
              <input
                type="number"
                value={bankBalanceInput}
                onChange={(e) => {
                  setBankBalanceInput(e.target.value);
                  setAdjustMsg("");
                }}
                placeholder="実際の口座残高を入力"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs tabular-nums"
              />
              {discrepancy !== null && (
                <div className="mt-1.5 flex items-center justify-between text-[11px]">
                  <span className={discrepancy === 0 ? "font-bold text-emerald-700" : "font-bold text-rose-600"}>
                    差異: {discrepancy === 0 ? "0円（一致）" : formatYen(discrepancy)}
                  </span>
                  {discrepancy < 0 && session?.permissions.manage_transactions && (
                    <button
                      onClick={postDiscrepancyAdjustment}
                      className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700"
                    >
                      不足を計上
                    </button>
                  )}
                </div>
              )}
              {adjustMsg && <div className="mt-1 text-[11px] font-semibold text-emerald-700">{adjustMsg}</div>}
            </div>
          </div>
        )}

        {/* フィルタバー & タブ */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={fiscalYear}
              onChange={(e) => setFiscalYear(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold"
            >
              {(data?.fiscalYears ?? [{ year: 2026 }]).map((fy) => (
                <option key={fy.year} value={fy.year}>
                  {fy.year}年度
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                onClick={() => setFundFilter("all")}
                className={`rounded-md px-3 py-1 font-semibold ${
                  fundFilter === "all" ? "bg-[#ffc6c1] text-[#4a1d1f]" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                合算
              </button>
              {data?.funds.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFundFilter(f.id)}
                  className={`rounded-md px-3 py-1 font-semibold ${
                    fundFilter === f.id ? "bg-[#ffc6c1] text-[#4a1d1f]" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {f.name}のみ
                </button>
              ))}
            </div>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {[
              { id: "sheet", label: "収支表（カテゴリ×月）" },
              { id: "monthly", label: "月別比較" },
              { id: "yearly", label: "年度別比較" },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id as typeof tab)}
                className={`rounded-md px-3 py-1.5 font-bold ${
                  tab === t.id ? "bg-white text-[#4a1d1f] shadow-2xs" : "text-slate-600"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* TAB 1: 収支表（カテゴリ×月） */}
        {data && tab === "sheet" && (
          <div className="overflow-x-auto rounded-2xl border border-slate-300 bg-white shadow-2xs">
            <table className="w-full min-w-[1100px] border-collapse text-xs [&_td]:border [&_td]:border-slate-200 [&_th]:border [&_th]:border-slate-300/70">
              <thead>
                <tr className="bg-[#ffc6c1] text-[#4a1d1f]">
                  <th className="sticky left-0 z-10 bg-[#ffc6c1] px-3 py-2.5 text-left shadow-[inset_-1px_0_0_0_#cbd5e1]">項目</th>
                  <th className="px-2 py-2.5 text-right">予算額</th>
                  {FISCAL_MONTHS.map((m) => (
                    <th key={m} className="px-2 py-2.5 text-right">
                      {m}月
                    </th>
                  ))}
                  <th className="px-2.5 py-2.5 text-right">年間合計</th>
                  <th className="px-2.5 py-2.5 text-right">差額</th>
                  <th className="px-2.5 py-2.5 text-right">執行率</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {/* 収入の部 */}
                <tr className="bg-[#fff0ee] font-bold text-[#4a1d1f]">
                  <td colSpan={17} className="px-3 py-1.5">
                    収入の部（差額 ＝ 実績 − 予算）
                  </td>
                </tr>
                {data.sheet.incomeRows.map((row, idx) => {
                  const isFundBoundary =
                    fundFilter === "all" && idx > 0 && data.sheet.incomeRows[idx - 1].fundId !== row.fundId;
                  return (
                  <tr
                    key={row.categoryId}
                    className={`hover:bg-slate-50 ${isFundBoundary ? "[&>td]:border-t-2 [&>td]:border-t-[#d98c84]" : ""}`}
                  >
                    <td className="sticky left-0 bg-white px-3 py-2 font-medium text-slate-800 whitespace-nowrap shadow-[inset_-1px_0_0_0_#cbd5e1]">
                      {fundFilter === "all" && (
                        <span className="mr-1.5 rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-500">
                          {row.fundName}
                        </span>
                      )}
                      {row.minorName ? `${row.majorName} / ${row.minorName}` : row.majorName}
                    </td>
                    <td className="px-2 py-2 text-right text-slate-600">{formatReportAmount(row.budget)}</td>
                    {FISCAL_MONTHS.map((m) => (
                      <td key={m} className="px-2 py-2 text-right text-slate-700">
                        {row.isCarryoverRow ? "-" : row.monthly[m] ? row.monthly[m].toLocaleString("ja-JP") : ""}
                      </td>
                    ))}
                    <td className="px-2.5 py-2 text-right font-semibold">{formatReportAmount(row.actualTotal)}</td>
                    <td
                      className={`px-2.5 py-2 text-right font-semibold ${
                        row.variance < 0 ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      {formatReportAmount(row.variance)}
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-500">
                      {row.executionRate !== null ? `${row.executionRate}%` : "-"}
                    </td>
                  </tr>
                  );
                })}
                <tr className="bg-slate-100 font-bold text-slate-900">
                  <td className="sticky left-0 bg-slate-100 px-3 py-2 shadow-[inset_-1px_0_0_0_#cbd5e1]">収入合計（繰越含む）</td>
                  <td className="px-2 py-2 text-right">{formatReportAmount(data.sheet.incomeBudgetTotal)}</td>
                  {FISCAL_MONTHS.map((m) => (
                    <td key={m} className="px-2 py-2 text-right">
                      {data.sheet.incomeMonthlyTotals[m].toLocaleString("ja-JP")}
                    </td>
                  ))}
                  <td className="px-2.5 py-2 text-right">{formatReportAmount(data.sheet.incomeActualTotal)}</td>
                  <td
                    className={`px-2.5 py-2 text-right ${
                      data.sheet.incomeVarianceTotal < 0 ? "text-rose-600" : "text-emerald-700"
                    }`}
                  >
                    {formatReportAmount(data.sheet.incomeVarianceTotal)}
                  </td>
                  <td className="px-2.5 py-2 text-right">-</td>
                </tr>

                {/* 支出の部 */}
                <tr className="bg-rose-50/70 font-bold text-rose-900">
                  <td colSpan={17} className="px-3 py-1.5">
                    支出の部（差額 ＝ 予算 − 実績）
                  </td>
                </tr>
                {data.sheet.expenseRows.map((row, idx) => {
                  const isFundBoundary =
                    fundFilter === "all" && idx > 0 && data.sheet.expenseRows[idx - 1].fundId !== row.fundId;
                  return (
                  <tr
                    key={row.categoryId}
                    className={`hover:bg-slate-50 ${isFundBoundary ? "[&>td]:border-t-2 [&>td]:border-t-[#d98c84]" : ""}`}
                  >
                    <td className="sticky left-0 bg-white px-3 py-2 font-medium text-slate-800 whitespace-nowrap shadow-[inset_-1px_0_0_0_#cbd5e1]">
                      {fundFilter === "all" && (
                        <span className="mr-1.5 rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-500">
                          {row.fundName}
                        </span>
                      )}
                      {row.minorName ? `${row.majorName} / ${row.minorName}` : row.majorName}
                    </td>
                    <td className="px-2 py-2 text-right text-slate-600">{formatReportAmount(row.budget)}</td>
                    {FISCAL_MONTHS.map((m) => (
                      <td key={m} className="px-2 py-2 text-right text-slate-700">
                        {row.monthly[m] ? row.monthly[m].toLocaleString("ja-JP") : ""}
                      </td>
                    ))}
                    <td className="px-2.5 py-2 text-right font-semibold">{formatReportAmount(row.actualTotal)}</td>
                    <td
                      className={`px-2.5 py-2 text-right font-semibold ${
                        row.variance < 0 ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      {formatReportAmount(row.variance)}
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-500">
                      {row.executionRate !== null ? `${row.executionRate}%` : "-"}
                    </td>
                  </tr>
                  );
                })}
                <tr className="bg-slate-100 font-bold text-slate-900">
                  <td className="sticky left-0 bg-slate-100 px-3 py-2 shadow-[inset_-1px_0_0_0_#cbd5e1]">支出合計</td>
                  <td className="px-2 py-2 text-right">{formatReportAmount(data.sheet.expenseBudgetTotal)}</td>
                  {FISCAL_MONTHS.map((m) => (
                    <td key={m} className="px-2 py-2 text-right">
                      {data.sheet.expenseMonthlyTotals[m].toLocaleString("ja-JP")}
                    </td>
                  ))}
                  <td className="px-2.5 py-2 text-right">{formatReportAmount(data.sheet.expenseActualTotal)}</td>
                  <td
                    className={`px-2.5 py-2 text-right ${
                      data.sheet.expenseVarianceTotal < 0 ? "text-rose-600" : "text-emerald-700"
                    }`}
                  >
                    {formatReportAmount(data.sheet.expenseVarianceTotal)}
                  </td>
                  <td className="px-2.5 py-2 text-right">-</td>
                </tr>

                {/* 単月収支 & 累積残高 */}
                <tr className="bg-amber-50/70 font-bold text-slate-900">
                  <td className="sticky left-0 bg-amber-50 px-3 py-2 shadow-[inset_-1px_0_0_0_#cbd5e1]">単月収支</td>
                  <td className="px-2 py-2 text-right">-</td>
                  {FISCAL_MONTHS.map((m) => (
                    <td
                      key={m}
                      className={`px-2 py-2 text-right ${
                        data.sheet.monthlyNet[m] < 0 ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      {formatReportAmount(data.sheet.monthlyNet[m])}
                    </td>
                  ))}
                  <td className="px-2.5 py-2 text-right">
                    {formatReportAmount(
                      data.sheet.incomeActualTotal - data.sheet.carryoverTotal - data.sheet.expenseActualTotal
                    )}
                  </td>
                  <td colSpan={2} />
                </tr>
                <tr className="bg-[#ffc6c1]/40 font-bold text-[#4a1d1f]">
                  <td className="sticky left-0 bg-[#ffe4e1] px-3 py-2 shadow-[inset_-1px_0_0_0_#cbd5e1]">
                    累積残高（期首繰越 {formatReportAmount(data.sheet.carryoverTotal)}）
                  </td>
                  <td className="px-2 py-2 text-right">-</td>
                  {FISCAL_MONTHS.map((m) => (
                    <td key={m} className="px-2 py-2 text-right">
                      {formatReportAmount(data.sheet.monthlyCumulativeBalance[m])}
                    </td>
                  ))}
                  <td className="px-2.5 py-2 text-right text-sm">{formatReportAmount(data.sheet.endingBalance)}</td>
                  <td colSpan={2} />
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 2: 月別比較 */}
        {data && tab === "monthly" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                <Calculator className="h-4 w-4 text-[#b84a45]" />
                比較対象月:
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-bold"
                >
                  {FISCAL_MONTHS.map((m) => (
                    <option key={m} value={m}>
                      {m}月
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap gap-4 text-xs tabular-nums">
                <div>
                  <span className="text-slate-500">当月収入: </span>
                  <span className="font-bold">{formatYen(data.monthlyComparison.summary.currentIncome)}</span>
                  <span className="ml-1 text-slate-400">
                    (前月比 {formatReportAmount(data.monthlyComparison.summary.currentIncome - data.monthlyComparison.summary.prevMonthIncome)} / 前年同月比 {formatReportAmount(data.monthlyComparison.summary.currentIncome - data.monthlyComparison.summary.prevYearIncome)})
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">当月支出: </span>
                  <span className="font-bold">{formatYen(data.monthlyComparison.summary.currentExpense)}</span>
                  <span className="ml-1 text-slate-400">
                    (前月比 {formatReportAmount(data.monthlyComparison.summary.currentExpense - data.monthlyComparison.summary.prevMonthExpense)} / 前年同月比 {formatReportAmount(data.monthlyComparison.summary.currentExpense - data.monthlyComparison.summary.prevYearExpense)})
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h3 className="mb-3 text-sm font-bold text-slate-800">{fiscalYear}年度 月ごとの収入・支出・残高推移</h3>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={data.monthlyComparison.series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v) => formatYen(Number(v))} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="income" name="収入" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expense" name="支出" fill="#e11d48" radius={[4, 4, 0, 0]} />
                    <Line type="monotone" dataKey="cumulativeBalance" name="累積残高" stroke="#0f766e" strokeWidth={2.5} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h3 className="mb-3 text-sm font-bold text-slate-800">{selectedMonth}月 カテゴリ別 前月比・前年同月比</h3>
              {data.monthlyComparison.categoryDeltas.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-400">比較対象の取引はありません</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs tabular-nums [&_td]:border [&_td]:border-slate-200 [&_th]:border [&_th]:border-slate-200">
                    <thead>
                      <tr className="bg-slate-50 text-slate-600">
                        <th className="px-2.5 py-2 text-left">区分 / カテゴリ</th>
                        <th className="px-2.5 py-2 text-right">当月</th>
                        <th className="px-2.5 py-2 text-right">前月</th>
                        <th className="px-2.5 py-2 text-right">前月比</th>
                        <th className="px-2.5 py-2 text-right">前年同月</th>
                        <th className="px-2.5 py-2 text-right">前年同月比</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.monthlyComparison.categoryDeltas.map((d) => (
                        <tr key={d.categoryId} className="hover:bg-slate-50">
                          <td className="px-2.5 py-2">
                            <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                              {d.type === "income" ? "収入" : "支出"}
                            </span>
                            {d.label}
                          </td>
                          <td className="px-2.5 py-2 text-right font-semibold">{formatYen(d.currentVal)}</td>
                          <td className="px-2.5 py-2 text-right text-slate-500">{formatYen(d.prevMonthVal)}</td>
                          <td className="px-2.5 py-2 text-right">{formatReportAmount(d.momDiff)}</td>
                          <td className="px-2.5 py-2 text-right text-slate-500">{formatYen(d.prevYearVal)}</td>
                          <td className="px-2.5 py-2 text-right">{formatReportAmount(d.yoyDiff)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: 年度別比較 */}
        {data && tab === "yearly" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs">
              <span className="font-bold text-slate-700">比較する年度:</span>
              <span className="font-bold text-[#b84a45]">{fiscalYear}年度</span>
              <span>vs</span>
              <select
                value={compareYear}
                onChange={(e) => setCompareYear(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-2.5 py-1 font-bold"
              >
                {data.fiscalYears.map((fy) => (
                  <option key={fy.year} value={fy.year}>
                    {fy.year}年度
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h3 className="mb-3 text-sm font-bold text-slate-800">年度合計の推移グラフ</h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.yearlyComparison.yearlyTotals}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v) => formatYen(Number(v))} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="income" name="収入合計（繰越含）" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expense" name="支出合計" fill="#e11d48" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="endingBalance" name="期末残高" fill="#0f766e" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h3 className="mb-3 text-sm font-bold text-slate-800">
                カテゴリ別 年度比較（{fiscalYear}年度 vs {compareYear}年度）
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs tabular-nums [&_td]:border [&_td]:border-slate-200 [&_th]:border [&_th]:border-slate-200">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600">
                      <th className="px-2.5 py-2 text-left">カテゴリ</th>
                      <th className="px-2.5 py-2 text-right">{compareYear}年度</th>
                      <th className="px-2.5 py-2 text-right">{fiscalYear}年度</th>
                      <th className="px-2.5 py-2 text-right">増減額</th>
                      <th className="px-2.5 py-2 text-right">増減率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ...data.yearlyComparison.incomeComparison.map((r) => ({ ...r, section: "収入" })),
                      ...data.yearlyComparison.expenseComparison.map((r) => ({ ...r, section: "支出" })),
                    ].map((r) => (
                      <tr key={r.categoryId} className="hover:bg-slate-50">
                        <td className="px-2.5 py-2">
                          <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                            {r.section}
                          </span>
                          {r.minorName ? `${r.majorName} / ${r.minorName}` : r.majorName}
                        </td>
                        <td className="px-2.5 py-2 text-right text-slate-600">{formatYen(r.compareAmount)}</td>
                        <td className="px-2.5 py-2 text-right font-semibold">{formatYen(r.baseAmount)}</td>
                        <td className="px-2.5 py-2 text-right">{formatReportAmount(r.diff)}</td>
                        <td className="px-2.5 py-2 text-right text-slate-500">
                          {r.rate !== null ? `${r.rate > 0 ? "+" : ""}${r.rate}%` : "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
