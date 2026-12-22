"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { MEMBER_CATEGORIES, PARTS } from "@/lib/constants";
import type { MemberDuesMatrixRow } from "@/lib/domain/dues";
import { FISCAL_MONTHS, formatYen } from "@/lib/domain/fiscal";
import type { FeePlan, FiscalYear } from "@/lib/types";

export default function DuesMatrixPage() {
  const { session } = useAuth();
  const [fiscalYear, setFiscalYear] = useState<number>(2026);
  const [fiscalYears, setFiscalYears] = useState<FiscalYear[]>([]);
  const [feePlan, setFeePlan] = useState<FeePlan | null>(null);
  const [rows, setRows] = useState<MemberDuesMatrixRow[]>([]);

  const [partFilter, setPartFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [unpaidOnly, setUnpaidOnly] = useState<boolean>(false);
  const [exemptEditMode, setExemptEditMode] = useState<boolean>(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState<string>("");

  const canManageMembers = Boolean(session?.permissions.manage_members);

  const load = useCallback(async () => {
    const res = await fetch(`/api/dues?fiscalYear=${fiscalYear}`);
    if (res.ok) {
      const d = await res.json();
      setFiscalYears(d.fiscalYears ?? []);
      setFeePlan(d.feePlan ?? null);
      setRows(d.matrix ?? []);
    }
  }, [fiscalYear]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (partFilter !== "all" && r.member.part !== partFilter) return false;
      if (categoryFilter !== "all" && r.currentCategory !== categoryFilter) return false;
      if (unpaidOnly && r.totalUnpaid === 0) return false;
      return true;
    });
  }, [rows, partFilter, categoryFilter, unpaidOnly]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, r) => ({
        expected: acc.expected + r.totalExpected,
        paid: acc.paid + r.totalPaid,
        unpaid: acc.unpaid + r.totalUnpaid,
        unpaidMembers: acc.unpaidMembers + (r.totalUnpaid > 0 ? 1 : 0),
      }),
      { expected: 0, paid: 0, unpaid: 0, unpaidMembers: 0 }
    );
  }, [filtered]);

  const toggleMonthExemption = async (row: MemberDuesMatrixRow, month: string) => {
    if (!canManageMembers || !exemptEditMode) return;
    if (row.member.dues_exempt) {
      setToast(`${row.member.name} さんは全期間免除のため、団員管理画面から変更してください`);
      return;
    }
    const current = row.member.exempt_months ?? [];
    const willExempt = !current.includes(month);
    const nextMonths = willExempt
      ? [...current, month].sort()
      : current.filter((m) => m !== month);

    const key = `${row.member.id}:${month}`;
    setBusyKey(key);
    setToast("");
    try {
      const res = await fetch(`/api/members/${row.member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exempt_months: nextMonths }),
      });
      if (res.ok) {
        setToast(
          `${row.member.name} さんの ${month} を${willExempt ? "「免除」に設定" : "免除解除"}しました`
        );
        await load();
      }
    } finally {
      setBusyKey(null);
    }
  };

  const toggleEntranceExemption = async (row: MemberDuesMatrixRow) => {
    if (!canManageMembers || !exemptEditMode) return;
    if (row.member.dues_exempt) {
      setToast(`${row.member.name} さんは全期間免除のため、団員管理画面から変更してください`);
      return;
    }
    const willExempt = !row.member.entrance_fee_exempt;
    const key = `${row.member.id}:entrance`;
    setBusyKey(key);
    setToast("");
    try {
      const res = await fetch(`/api/members/${row.member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entrance_fee_exempt: willExempt }),
      });
      if (res.ok) {
        setToast(
          `${row.member.name} さんの入団費を${willExempt ? "「免除」に設定" : "免除解除"}しました`
        );
        await load();
      }
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <AppShell
      title="団費集金名簿"
      subtitle="在籍期間から月ごとの請求額を自動計算し、納入記録と突き合わせて色分け表示（休団中は借用でも500円一律）"
    >
      <div className="space-y-4">
        {/* KPI & 料金表 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">年間請求見込（表示対象）</div>
            <div className="mt-1 text-xl font-bold tabular-nums">{formatYen(totals.expected)}</div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
            <div className="text-xs text-emerald-800">納入済み合計</div>
            <div className="mt-1 text-xl font-bold text-emerald-800 tabular-nums">{formatYen(totals.paid)}</div>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
            <div className="text-xs text-rose-800">未納合計</div>
            <div className="mt-1 text-xl font-bold text-rose-700 tabular-nums">{formatYen(totals.unpaid)}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">未納がある団員数</div>
            <div className="mt-1 text-xl font-bold tabular-nums">
              {totals.unpaidMembers} 名 <span className="text-xs font-normal text-slate-400">/ {filtered.length} 名</span>
            </div>
          </div>
        </div>

        {/* フィルタ */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={fiscalYear}
              onChange={(e) => setFiscalYear(Number(e.target.value))}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold"
            >
              {(fiscalYears.length > 0 ? fiscalYears : [{ year: 2026 }]).map((fy) => (
                <option key={fy.year} value={fy.year}>
                  {fy.year}年度
                </option>
              ))}
            </select>

            <select
              value={partFilter}
              onChange={(e) => setPartFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5"
            >
              <option value="all">全パート</option>
              {PARTS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5"
            >
              <option value="all">全区分</option>
              {MEMBER_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-semibold text-rose-800">
              <input
                type="checkbox"
                checked={unpaidOnly}
                onChange={(e) => setUnpaidOnly(e.target.checked)}
                className="accent-rose-600"
              />
              未納者のみ抽出
            </label>

            {canManageMembers && (
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-400 bg-slate-200 px-3 py-1.5 font-semibold text-slate-900">
                <input
                  type="checkbox"
                  checked={exemptEditMode}
                  onChange={(e) => {
                    setExemptEditMode(e.target.checked);
                    setToast("");
                  }}
                  className="accent-slate-700"
                />
                月別・入団費免除を編集
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">■ 納入済</span>
            <span className="rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">■ 承認待ち</span>
            <span className="rounded bg-rose-100 px-2 py-0.5 font-semibold text-rose-800">■ 未納</span>
            <span className="rounded bg-purple-100 px-2 py-0.5 font-semibold text-purple-800">■ 休団（休団費）</span>
            <span className="rounded bg-slate-300 px-2 py-0.5 font-semibold text-slate-900">■ 免除</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-500">■ 対象外</span>
          </div>
        </div>

        {exemptEditMode && (
          <div className="rounded-xl border border-slate-400 bg-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-900">
            免除の編集モード中：表内の「入団費」セル、または「未納」「休団」「免除」の月セルをクリックすると免除を切り替えられます。
          </div>
        )}
        {toast && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800">
            {toast}
          </div>
        )}

        {/* マトリクス本体（上下・左右スクロール対応の固定ヘッダー＆固定氏名列） */}
        <div className="max-h-[72vh] overflow-auto rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <table className="w-full min-w-[1150px] border-separate border-spacing-0 text-xs">
            <thead>
              <tr className="text-[#4a1d1f]">
                <th className="sticky left-0 top-0 z-30 border-b border-r border-[#d98c84] bg-[#ffc6c1] px-3 py-2.5 text-left">
                  氏名
                </th>
                <th className="sticky top-0 z-20 border-b border-r border-[#e5a8a1] bg-[#ffc6c1] px-2 py-2.5 text-left">
                  パート
                </th>
                <th className="sticky top-0 z-20 border-b border-r border-[#e5a8a1] bg-[#ffc6c1] px-2 py-2.5 text-left">
                  区分
                </th>
                <th className="sticky top-0 z-20 border-b border-r border-[#d98c84] bg-[#ffc6c1] px-2 py-2.5 text-center">
                  入団費
                </th>
                {FISCAL_MONTHS.map((m, mIdx) => (
                  <th
                    key={m}
                    className={`sticky top-0 z-20 border-b border-r ${
                      mIdx === FISCAL_MONTHS.length - 1 ? "border-r-[#d98c84]" : "border-r-[#e5a8a1]"
                    } border-b-[#e5a8a1] bg-[#ffc6c1] px-1.5 py-2.5 text-center`}
                  >
                    {m}月
                  </th>
                ))}
                <th className="sticky top-0 z-20 border-b border-r border-[#e5a8a1] bg-[#ffc6c1] px-2.5 py-2.5 text-right">
                  納入済
                </th>
                <th className="sticky top-0 z-20 border-b border-[#e5a8a1] bg-[#ffc6c1] px-2.5 py-2.5 text-right">
                  未納額
                </th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {filtered.map((r, idx) => {
                const isPartEnd = idx < filtered.length - 1 && filtered[idx + 1].member.part !== r.member.part;
                const rowBorder = isPartEnd ? "border-b-2 border-b-[#d98c84]" : "border-b border-slate-200/80";
                return (
                <tr key={r.member.id} className="group hover:bg-slate-50/80">
                  <td className={`sticky left-0 z-10 ${rowBorder} border-r border-r-slate-300 bg-white px-3 py-2 font-bold text-slate-900 whitespace-nowrap group-hover:bg-slate-50`}>
                    {r.member.name}
                    {r.member.dues_exempt && (
                      <span className="ml-1 rounded bg-slate-300 px-1 text-[10px] font-bold text-slate-900">
                        免除
                      </span>
                    )}
                    {r.member.status === "resigned" && (
                      <span className="ml-1 rounded bg-slate-200 px-1 text-[10px] font-normal text-slate-600">
                        退団
                      </span>
                    )}
                  </td>
                  <td className={`${rowBorder} border-r border-r-slate-200 px-2 py-2 text-slate-600 whitespace-nowrap`}>{r.member.part}</td>
                  <td className={`${rowBorder} border-r border-r-slate-200 px-2 py-2 whitespace-nowrap`}>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">
                      {r.currentCategory ?? "-"}
                    </span>
                  </td>
                  <td
                    onClick={() => {
                      if (exemptEditMode && canManageMembers && !r.member.dues_exempt && !r.entranceFee.paid) {
                        toggleEntranceExemption(r);
                      }
                    }}
                    title={
                      exemptEditMode && canManageMembers && !r.member.dues_exempt && !r.entranceFee.paid
                        ? r.entranceFee.exempt
                          ? "クリックで入団費免除を解除"
                          : "クリックで入団費を免除"
                        : undefined
                    }
                    className={`${rowBorder} border-r border-r-slate-300 px-1.5 py-2 text-center ${
                      exemptEditMode && canManageMembers && !r.member.dues_exempt && !r.entranceFee.paid
                        ? "cursor-pointer ring-inset hover:ring-2 hover:ring-slate-600 transition"
                        : ""
                    } ${r.entranceFee.exempt ? "bg-slate-300/80" : ""} ${busyKey === `${r.member.id}:entrance` ? "opacity-50" : ""}`}
                  >
                    {r.entranceFee.exempt ? (
                      <span className="rounded bg-slate-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        免除
                      </span>
                    ) : !r.entranceFee.applicableInYear ? (
                      <span className="text-slate-300">-</span>
                    ) : r.entranceFee.paid ? (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                        済 {r.entranceFee.paidAmount.toLocaleString()}
                      </span>
                    ) : r.entranceFee.pending ? (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                        承認待 {r.entranceFee.expectedAmount.toLocaleString()}
                      </span>
                    ) : (
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                        未 {r.entranceFee.expectedAmount.toLocaleString()}
                      </span>
                    )}
                  </td>
                  {r.months.map((cell, mIdx) => {
                    const isBusy = busyKey === `${r.member.id}:${cell.month}`;
                    const colBorder =
                      mIdx === r.months.length - 1
                        ? "border-r border-r-slate-300"
                        : "border-r border-r-slate-200";
                    const clickable =
                      exemptEditMode &&
                      canManageMembers &&
                      !r.member.dues_exempt &&
                      (cell.state === "unpaid" || cell.state === "on_leave_unpaid" || cell.state === "exempt");
                    const clickProps = clickable
                      ? {
                          onClick: () => toggleMonthExemption(r, cell.month),
                          title: cell.state === "exempt" ? "クリックで免除解除" : "クリックでこの月を免除",
                        }
                      : {};
                    const interactiveCls = clickable
                      ? "cursor-pointer ring-inset hover:ring-2 hover:ring-slate-600 transition"
                      : "";

                    if (cell.state === "exempt") {
                      return (
                        <td
                          key={cell.month}
                          {...clickProps}
                          className={`${rowBorder} ${colBorder} bg-slate-300/85 px-1 py-2 text-center ${interactiveCls} ${isBusy ? "opacity-50" : ""}`}
                        >
                          <div className="text-[10px] font-bold text-slate-900">免除</div>
                          <div className="text-[10px] text-slate-700">0</div>
                        </td>
                      );
                    }
                    if (cell.state === "not_applicable") {
                      return (
                        <td key={cell.month} className={`${rowBorder} ${colBorder} bg-slate-50 px-1 py-2 text-center text-[10px] text-slate-300`}>
                          対象外
                        </td>
                      );
                    }
                    if (cell.state === "paid") {
                      return (
                        <td key={cell.month} className={`${rowBorder} ${colBorder} bg-emerald-50 px-1 py-2 text-center`}>
                          <div className="text-[10px] font-bold text-emerald-800">済</div>
                          <div className="text-[10px] text-emerald-700">{cell.paidAmount.toLocaleString()}</div>
                        </td>
                      );
                    }
                    if (cell.state === "pending") {
                      return (
                        <td key={cell.month} className={`${rowBorder} ${colBorder} bg-amber-50 px-1 py-2 text-center`}>
                          <div className="text-[10px] font-bold text-amber-800">承認待</div>
                          <div className="text-[10px] text-amber-700">
                            {cell.paidAmount > 0
                              ? `済${cell.paidAmount.toLocaleString()}/残${cell.remainingAmount.toLocaleString()}`
                              : cell.expectedAmount.toLocaleString()}
                          </div>
                        </td>
                      );
                    }
                    if (cell.state === "on_leave_paid") {
                      return (
                        <td key={cell.month} className={`${rowBorder} ${colBorder} bg-sky-50 px-1 py-2 text-center`}>
                          <div className="text-[10px] font-bold text-sky-800">休・済</div>
                          <div className="text-[10px] text-sky-700">{cell.paidAmount.toLocaleString()}</div>
                        </td>
                      );
                    }
                    if (cell.state === "on_leave_pending") {
                      return (
                        <td key={cell.month} className={`${rowBorder} ${colBorder} bg-amber-50 px-1 py-2 text-center`}>
                          <div className="text-[10px] font-bold text-amber-800">休・待</div>
                          <div className="text-[10px] text-amber-700">{cell.expectedAmount.toLocaleString()}</div>
                        </td>
                      );
                    }
                    if (cell.state === "on_leave_unpaid") {
                      return (
                        <td
                          key={cell.month}
                          {...clickProps}
                          className={`${rowBorder} ${colBorder} bg-purple-50 px-1 py-2 text-center ${interactiveCls} ${isBusy ? "opacity-50" : ""}`}
                        >
                          <div className="text-[10px] font-bold text-purple-800">
                            {cell.paidAmount > 0 ? "休・一部" : "休団"}
                          </div>
                          <div className="text-[10px] text-purple-700">
                            {cell.paidAmount > 0
                              ? `済${cell.paidAmount.toLocaleString()}/残${cell.remainingAmount.toLocaleString()}`
                              : cell.expectedAmount.toLocaleString()}
                          </div>
                        </td>
                      );
                    }
                    return (
                      <td
                        key={cell.month}
                        {...clickProps}
                        className={`${rowBorder} ${colBorder} bg-rose-50 px-1 py-2 text-center ${interactiveCls} ${isBusy ? "opacity-50" : ""}`}
                      >
                        <div className="text-[10px] font-bold text-rose-700">
                          {cell.paidAmount > 0 ? "未納(一部)" : "未納"}
                        </div>
                        <div className="text-[10px] text-rose-600">
                          {cell.paidAmount > 0
                            ? `済${cell.paidAmount.toLocaleString()}/残${cell.remainingAmount.toLocaleString()}`
                            : cell.expectedAmount.toLocaleString()}
                        </div>
                      </td>
                    );
                  })}
                  <td className={`${rowBorder} border-r border-r-slate-200 px-2.5 py-2 text-right font-semibold text-emerald-700`}>
                    {formatYen(r.totalPaid)}
                  </td>
                  <td
                    className={`${rowBorder} px-2.5 py-2 text-right font-bold ${
                      r.totalUnpaid > 0 ? "text-rose-600" : "text-slate-400"
                    }`}
                  >
                    {formatYen(r.totalUnpaid)}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {feePlan && (
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-[11px] text-slate-600">
            <span className="font-bold text-slate-800">{fiscalYear}年度 料金設定: </span>
            社会人 {feePlan.adult_fee.toLocaleString()}円 ／ 大学生 {feePlan.university_fee.toLocaleString()}円 ／ 高校生{" "}
            {feePlan.high_school_fee.toLocaleString()}円 ／ 社会人(借用) {feePlan.adult_rental_fee.toLocaleString()}円 ／ 大学生(借用){" "}
            {feePlan.university_rental_fee.toLocaleString()}円 ／ 高校生(借用) {feePlan.high_school_rental_fee.toLocaleString()}円 ／ 休団費{" "}
            {feePlan.leave_fee.toLocaleString()}円 ／ 入団費 {feePlan.entrance_fee.toLocaleString()}円
          </div>
        )}
      </div>
    </AppShell>
  );
}
