"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, Camera, CheckCircle2, FileUp, Info, Landmark } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { REQUEST_TYPE_LABELS } from "@/lib/constants";
import { formatMonthFull, formatYen, getDefaultFiscalYear, getFiscalYearMonths, getTodayIso } from "@/lib/domain/fiscal";
import type { Category, FeePlan, FiscalYear, Fund, RefundMethod, RequestType } from "@/lib/types";

interface DuesMonthBreakdown {
  month: string;
  amount: number;
  paidAmount?: number;
  remainingAmount?: number;
  status: "在団" | "休団" | null;
  category: string | null;
  applicable: boolean;
  exempt?: boolean;
}

interface DuesCalcResponse {
  total: number;
  breakdown: DuesMonthBreakdown[];
  fiscalYearBreakdown?: DuesMonthBreakdown[];
  paidMonths: string[];
  pendingMonths?: string[];
  exemptAll?: boolean;
  entranceExempt?: boolean;
  entranceFeeAmount?: number;
  exemptMonths?: string[];
  notApplicableMonths?: string[];
  entrancePaid: boolean;
  entrancePending?: boolean;
}

const REQUEST_TYPES: Array<{ value: RequestType; label: string; desc: string }> = [
  { value: "dues_payment", label: "団費の支払い", desc: "対象月を選択すると金額が自動提案されます（入団費の同時申請も可）" },
  { value: "entrance_fee", label: "入団費の支払い", desc: "入団費のみ単独申請する場合（一律1,000円）" },
  { value: "other_income", label: "その他の入金", desc: "体験費・協賛金・HoG参加費など" },
  { value: "reimbursement", label: "立替精算の請求", desc: "楽譜・備品などの立替払い（返金方法を選択可）" },
  { value: "transport_fee", label: "運搬費の申請", desc: "楽器運搬費および付随経費の請求（団の支出・返金対象）" },
  { value: "direct_payment", label: "直接支払いの報告", desc: "団口座からの直接支払い・振込報告" },
];

function RequestFormInner() {
  const { session, refresh } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [categories, setCategories] = useState<Category[]>([]);
  const [funds, setFunds] = useState<Fund[]>([]);
  const [fiscalYears, setFiscalYears] = useState<FiscalYear[]>([]);
  const [feePlans, setFeePlans] = useState<FeePlan[]>([]);

  const [requestType, setRequestType] = useState<RequestType>(
    (searchParams.get("type") as RequestType) || "dues_payment"
  );
  const [occurredDate, setOccurredDate] = useState<string>(
    searchParams.get("date") || getTodayIso()
  );
  const [fundId, setFundId] = useState<string>(searchParams.get("fundId") || "");
  const [categoryId, setCategoryId] = useState<string>(searchParams.get("categoryId") || "");
  const [amount, setAmount] = useState<string>(searchParams.get("amount") || "");
  const [counterparty, setCounterparty] = useState<string>(searchParams.get("counterparty") || "");
  const [description, setDescription] = useState<string>(searchParams.get("description") || "");
  const [selectedMonths, setSelectedMonths] = useState<string[]>(() => {
    const m = searchParams.get("months");
    return m ? m.split(",").filter(Boolean) : [];
  });
  const [duesYear, setDuesYear] = useState<number>(2026);
  const [includeEntranceFee, setIncludeEntranceFee] = useState<boolean>(false);
  const [preferredRefundMethod, setPreferredRefundMethod] = useState<RefundMethod>("cash");
  const [bankAccountInfo, setBankAccountInfo] = useState<string>("");
  const [bankInitialized, setBankInitialized] = useState<boolean>(false);
  const [duesCalc, setDuesCalc] = useState<DuesCalcResponse | null>(null);
  const [files, setFiles] = useState<File[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  useEffect(() => {
    fetch("/api/requests?scope=mine")
      .then((r) => r.json())
      .then((d) => {
        const loadedFunds: Fund[] = d.funds ?? [];
        const loadedYears: FiscalYear[] = d.fiscalYears ?? [];
        setCategories(d.categories ?? []);
        setFunds(loadedFunds);
        setFiscalYears(loadedYears);
        setFeePlans(d.feePlans ?? []);
        if (!fundId && loadedFunds.length > 0) {
          setFundId(loadedFunds[0].id);
        }
        if (loadedYears.length > 0) setDuesYear(getDefaultFiscalYear(loadedYears));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (session?.member && !counterparty) {
      setCounterparty(session.member.name);
    }
    if (session?.member && !bankInitialized) {
      setBankAccountInfo(session.member.bank_account_info ?? "");
      setBankInitialized(true);
    }
  }, [session, counterparty, bankInitialized]);

  // 団費の対象月変更時に自動計算を呼び出す（第6章・一部納入残額＋入団費同時申請に対応）
  useEffect(() => {
    if (requestType !== "dues_payment" && requestType !== "entrance_fee") return;
    fetch("/api/requests/calculate-dues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        target_months: selectedMonths,
        fiscal_year: duesYear,
        include_entrance_fee: includeEntranceFee,
      }),
    })
      .then((r) => r.json())
      .then((d: DuesCalcResponse) => {
        setDuesCalc(d);
        if (requestType === "dues_payment") {
          const canAddEntrance =
            includeEntranceFee && !d.entrancePaid && !d.entranceExempt && !d.entrancePending;
          const entFee = canAddEntrance ? (d.entranceFeeAmount ?? 1000) : 0;
          const totalSuggested = d.total + entFee;
          setAmount(selectedMonths.length > 0 || canAddEntrance ? String(totalSuggested) : "");
        }
      })
      .catch(() => {});
  }, [requestType, selectedMonths, duesYear, includeEntranceFee]);

  // 入団費選択時に自動で1,000円（または当該年度料金）を提案
  useEffect(() => {
    if (requestType === "entrance_fee") {
      const plan = feePlans.find((fp) => fp.fiscal_year === duesYear);
      setAmount(String(plan?.entrance_fee ?? 1000));
    }
  }, [requestType, feePlans, duesYear]);

  // 運搬費選択時に自動で「運搬代」カテゴリを選択し、初期金額1,000円を提案
  useEffect(() => {
    if (requestType !== "transport_fee") return;
    const amour = funds.find((f) => f.code === "amour") ?? funds[0];
    const targetFundId = fundId || amour?.id || "";
    if (!fundId && amour) setFundId(amour.id);
    if (targetFundId) {
      const transportCat = categories.find(
        (c) => c.fund_id === targetFundId && c.type === "expense" && (c.name === "運搬代" || c.name.includes("運搬")) && c.is_active
      );
      if (transportCat && !categoryId) {
        setCategoryId(transportCat.id);
      }
    }
    if (!amount) {
      setAmount("1000");
    }
  }, [requestType, funds, categories, fundId, categoryId, amount]);

  const openYears = useMemo(
    () => fiscalYears.filter((y) => y.status === "open" && y.accepting_requests),
    [fiscalYears]
  );

  // 選択中の会計区分・種別に応じたリーフカテゴリ一覧
  const selectableCategories = useMemo(() => {
    const neededType =
      requestType === "reimbursement" || requestType === "transport_fee" || requestType === "direct_payment"
        ? "expense"
        : "income";
    const byFund = categories.filter(
      (c) => c.fund_id === fundId && c.type === neededType && c.is_active && c.system_key !== "carryover"
    );
    const parentIdsWithChildren = new Set(byFund.filter((c) => c.parent_id).map((c) => c.parent_id!));
    const parentNameMap = new Map(byFund.filter((c) => !c.parent_id).map((c) => [c.id, c.name]));

    return byFund
      .filter((c) => !parentIdsWithChildren.has(c.id))
      .map((c) => ({
        id: c.id,
        label: c.parent_id ? `${parentNameMap.get(c.parent_id) ?? ""} / ${c.name}` : c.name,
      }));
  }, [categories, fundId, requestType]);

  const yearMonths = useMemo(() => getFiscalYearMonths(duesYear), [duesYear]);

  const fyBreakdownMap = useMemo(() => {
    const map = new Map<string, DuesMonthBreakdown>();
    for (const item of duesCalc?.fiscalYearBreakdown ?? []) {
      map.set(item.month, item);
    }
    return map;
  }, [duesCalc?.fiscalYearBreakdown]);

  const isMonthUnselectable = (ym: string) => {
    const isPaid = duesCalc?.paidMonths.includes(ym) ?? false;
    const isPending = duesCalc?.pendingMonths?.includes(ym) ?? false;
    const isExempt = Boolean(duesCalc?.exemptAll) || (duesCalc?.exemptMonths?.includes(ym) ?? false);
    const isNotApplicable = duesCalc?.notApplicableMonths?.includes(ym) ?? false;
    return isPaid || isPending || isExempt || isNotApplicable;
  };

  const isLeaveMonth = (ym: string) => fyBreakdownMap.get(ym)?.status === "休団";

  const hasLeaveMonthInYear = useMemo(
    () => (duesCalc?.fiscalYearBreakdown ?? []).some((item) => item.status === "休団"),
    [duesCalc?.fiscalYearBreakdown]
  );

  const toggleMonth = (ym: string) => {
    setSelectedMonths((prev) => {
      // すでに選択済みの月をもう一度クリックした場合は選択解除
      if (prev.includes(ym)) {
        return prev.filter((x) => x !== ym);
      }
      // 未選択の月をクリックした場合：
      // ・通常在団月（復帰月含む）をクリック → 休団月はスキップし、一番古い未納の在団月（復帰月）から選択月までを自動選択
      // ・休団月をクリック → 未納の休団月のみを選択月まで自動選択（年度末一括精算用）
      const clickedIsLeave = isLeaveMonth(ym);
      const clickedIdx = yearMonths.indexOf(ym);
      const monthsToAdd =
        clickedIdx >= 0
          ? yearMonths
              .slice(0, clickedIdx + 1)
              .filter((m) => !isMonthUnselectable(m) && isLeaveMonth(m) === clickedIsLeave)
          : [ym];
      return Array.from(new Set([...prev, ...monthsToAdd])).sort();
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    setSubmitting(true);

    try {
      const fd = new FormData();
      fd.append("request_type", requestType);
      fd.append("occurred_date", occurredDate);
      fd.append("amount", String(Number(amount)));
      if (fundId) fd.append("fund_id", fundId);
      if (categoryId) fd.append("category_id", categoryId);
      fd.append("target_months", JSON.stringify(selectedMonths));
      if (requestType === "dues_payment" && includeEntranceFee) {
        fd.append("include_entrance_fee", "true");
      }
      if (requestType === "reimbursement" || requestType === "transport_fee") {
        fd.append("preferred_refund_method", preferredRefundMethod);
        if (preferredRefundMethod === "bank_transfer" && bankAccountInfo.trim()) {
          fd.append("bank_account_info", bankAccountInfo.trim());
        }
      }
      fd.append("counterparty", counterparty);
      fd.append("description", description);
      const resubmitFrom = searchParams.get("resubmit");
      if (resubmitFrom) fd.append("resubmit_from_id", resubmitFrom);
      for (const f of files) {
        fd.append("files", f);
      }

      const res = await fetch("/api/requests", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "申請の送信に失敗しました");
        setSubmitting(false);
        return;
      }

      await refresh();
      setSuccessMsg(
        `申請を受け付けました（${REQUEST_TYPE_LABELS[requestType]}）。会計・会計補佐へ通知されました。`
      );
      setTimeout(() => router.push("/mypage"), 1200);
    } catch {
      setError("通信エラーが発生しました");
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title="申請フォーム"
      subtitle="団費・入団費・立替精算・入金・直接支払いの申請（承認されると自動で記帳されます）"
    >
      <div className="mx-auto max-w-3xl">
        {searchParams.get("resubmit") && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <Info className="h-4 w-4 shrink-0" />
            <span>差し戻された申請の内容を引き継いでいます。修正して再提出してください。</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-7">
          {/* 1. 申請種別 */}
          <div>
            <label className="mb-2 block text-xs font-bold text-slate-700">1. 申請種別</label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {REQUEST_TYPES.map((t) => {
                const active = requestType === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => {
                      setRequestType(t.value);
                      setCategoryId("");
                      if (t.value === "transport_fee") {
                        setAmount("1000");
                      } else if (t.value !== "dues_payment" && t.value !== "entrance_fee") {
                        setAmount("");
                      }
                      setError("");
                    }}
                    className={`rounded-xl border p-3 text-left transition ${
                      active
                        ? "border-[#f2ada6] bg-[#fff0ee] ring-2 ring-[#ffc6c1]/60"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="text-sm font-bold text-slate-900">{t.label}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{t.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. 団費対象月選択（団費の支払い時） */}
          {requestType === "dues_payment" && (
            <div className="rounded-xl border border-[#f2ada6]/60 bg-[#fff5f4] p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="text-xs font-bold text-slate-800">2. 対象月（複数選択可）</label>
                  <p className="text-[11px] text-slate-500">
                    先の月をクリックすると、それ以前の未納月も自動でまとめて選択されます（もう一度クリックで個別に解除可）
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {selectedMonths.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedMonths([])}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      選択クリア
                    </button>
                  )}
                  <select
                    value={duesYear}
                    onChange={(e) => setDuesYear(Number(e.target.value))}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold"
                  >
                    {(openYears.length > 0 ? openYears : fiscalYears).map((fy) => (
                      <option key={fy.year} value={fy.year}>
                        {fy.year}年度
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {hasLeaveMonthInYear && (
                <div className="mb-3 flex items-start gap-2 rounded-lg border border-purple-200 bg-purple-50/90 px-3 py-2 text-[11px] text-purple-950">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-purple-700" />
                  <div>
                    <div className="font-bold">休団費は基本的に年度末に一括精算です</div>
                    <div className="mt-0.5 text-purple-800">
                      休団から復帰して団費を支払う場合は、休団月を除き一番古い未納の復帰月から自動で選択・充当されます（休団月のみを精算する場合は休団月を直接クリックしてください）。
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {yearMonths.map((ym) => {
                  const info = fyBreakdownMap.get(ym);
                  const isPaid = duesCalc?.paidMonths.includes(ym) ?? false;
                  const isPending = !isPaid && (duesCalc?.pendingMonths?.includes(ym) ?? false);
                  const isExempt = Boolean(duesCalc?.exemptAll) || (duesCalc?.exemptMonths?.includes(ym) ?? false);
                  const isNotApplicable = duesCalc?.notApplicableMonths?.includes(ym) ?? false;
                  const isLeave = info?.status === "休団";
                  const selected = selectedMonths.includes(ym);
                  return (
                    <button
                      key={ym}
                      type="button"
                      disabled={isPaid || isPending || isExempt || isNotApplicable}
                      onClick={() => toggleMonth(ym)}
                      className={`rounded-lg border px-2 py-2 text-center text-xs font-semibold transition ${
                        isPaid
                          ? isLeave
                            ? "cursor-not-allowed border-sky-200 bg-sky-50 text-sky-800 opacity-80"
                            : "cursor-not-allowed border-emerald-200 bg-emerald-50 text-emerald-700 opacity-75"
                          : isPending
                            ? "cursor-not-allowed border-amber-300 bg-amber-50 text-amber-900 opacity-90"
                            : isExempt
                              ? "cursor-not-allowed border-slate-400 bg-slate-300/85 text-slate-900"
                              : isNotApplicable
                                ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 opacity-70"
                                : selected
                                  ? isLeave
                                    ? "border-purple-600 bg-purple-600 text-white"
                                    : "border-[#d98c84] bg-[#ffc6c1] text-[#4a1d1f]"
                                  : isLeave
                                    ? "border-purple-300 bg-purple-50 text-purple-900 hover:border-purple-500"
                                    : "border-slate-200 bg-white text-slate-700 hover:border-[#f2ada6]"
                      }`}
                    >
                      <div className="flex items-center justify-center gap-1">
                        <span>{formatMonthFull(ym).replace(/^\d{4}年/, "")}</span>
                        {isLeave && !isExempt && !isNotApplicable && (
                          <span
                            className={`rounded px-1 py-0.2 text-[9px] font-bold ${
                              selected
                                ? "bg-white/20 text-white"
                                : isPaid
                                  ? "bg-sky-200 text-sky-900"
                                  : isPending
                                    ? "bg-amber-200 text-amber-950"
                                    : "bg-purple-200 text-purple-900"
                            }`}
                          >
                            休団
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[10px] tabular-nums opacity-85">
                        {isPaid
                          ? isLeave
                            ? "休団済"
                            : "納入済"
                          : isPending
                            ? "承認待ち"
                            : isExempt
                              ? "免除"
                              : isNotApplicable
                                ? "対象外"
                                : info
                                  ? (info.paidAmount ?? 0) > 0 && (info.remainingAmount ?? info.amount) < info.amount
                                    ? `残${(info.remainingAmount ?? info.amount).toLocaleString("ja-JP")}円`
                                    : `${info.amount.toLocaleString("ja-JP")}円`
                                  : "…"}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* 入団費の同時申請チェック（未納・未免除・未申請の団員に表示） */}
              {duesCalc && !duesCalc.entrancePaid && !duesCalc.entranceExempt && !duesCalc.entrancePending && (
                <label className="mt-3 flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#f2ada6] bg-white px-3 py-2.5 text-xs">
                  <input
                    type="checkbox"
                    checked={includeEntranceFee}
                    onChange={(e) => setIncludeEntranceFee(e.target.checked)}
                    className="h-4 w-4 accent-[#b84a45]"
                  />
                  <div>
                    <span className="font-bold text-[#4a1d1f]">
                      入団費（{formatYen(duesCalc.entranceFeeAmount ?? 1000)}）も同時に申請する
                    </span>
                    <span className="ml-1.5 text-[11px] text-slate-500">
                      ※ 帳簿には「入団金」と「団費」に分けて記録されます
                    </span>
                  </div>
                </label>
              )}

              {duesCalc && (selectedMonths.length > 0 || includeEntranceFee) && (
                <div className="mt-3 rounded-lg bg-white p-3 text-xs">
                  <div className="flex items-center justify-between font-bold text-[#4a1d1f]">
                    <span>
                      自動計算された請求額合計
                      （{selectedMonths.length > 0 ? `団費 ${selectedMonths.length}ヶ月分` : ""}
                      {selectedMonths.length > 0 && includeEntranceFee ? " ＋ " : ""}
                      {includeEntranceFee ? "入団費" : ""}）
                    </span>
                    <span className="text-base tabular-nums">
                      {formatYen(
                        duesCalc.total +
                          (includeEntranceFee && !duesCalc.entrancePaid && !duesCalc.entranceExempt
                            ? (duesCalc.entranceFeeAmount ?? 1000)
                            : 0)
                      )}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {includeEntranceFee && !duesCalc.entrancePaid && !duesCalc.entranceExempt && (
                      <span className="rounded bg-[#fff0ee] px-2 py-0.5 text-[11px] font-semibold text-[#4a1d1f]">
                        入団費: {formatYen(duesCalc.entranceFeeAmount ?? 1000)}
                      </span>
                    )}
                    {duesCalc.breakdown.map((b) => (
                      <span
                        key={b.month}
                        className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"
                      >
                        {b.month}:{" "}
                        {b.exempt
                          ? "免除 ¥0"
                          : b.applicable
                            ? (b.paidAmount ?? 0) > 0
                              ? `${b.status === "休団" ? "休団費" : b.category} 残${formatYen(b.remainingAmount ?? b.amount)}（既払${formatYen(b.paidAmount ?? 0)}）`
                              : `${b.status === "休団" ? "休団費" : b.category} ${formatYen(b.amount)}`
                            : "対象外"}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {requestType === "entrance_fee" && duesCalc?.entrancePaid && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0" />
              あなたの入団費はすでに納入済みとして記録されています。
            </div>
          )}

          {requestType === "entrance_fee" && duesCalc?.entrancePending && !duesCalc?.entrancePaid && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0" />
              あなたの入団費の支払い申請は現在「承認待ち」です（重複申請にご注意ください）。
            </div>
          )}

          {requestType === "entrance_fee" && duesCalc?.entranceExempt && !duesCalc?.entrancePaid && (
            <div className="flex items-center gap-2 rounded-xl border border-slate-400 bg-slate-200 p-3 text-xs font-semibold text-slate-900">
              <Info className="h-4 w-4 shrink-0" />
              あなたの入団費は免除対象に設定されています（支払い申請は不要です）。
            </div>
          )}

          {requestType === "transport_fee" && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-semibold text-amber-950">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <div>運搬費1,000円とその他請求金額を合わせた額を記入してください。</div>
                <div className="mt-0.5 font-normal text-amber-800">
                  ※団の支出（運搬代）として記帳され、承認後に返金対象となります。高速代・駐車場代等がある場合は領収書も添付してください。
                </div>
              </div>
            </div>
          )}

          {/* 3. 会計区分 & カテゴリ（団費・入団費以外） */}
          {requestType !== "dues_payment" && requestType !== "entrance_fee" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">会計区分</label>
                <select
                  value={fundId}
                  onChange={(e) => {
                    setFundId(e.target.value);
                    setCategoryId("");
                  }}
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#b84a45] focus:outline-none"
                >
                  {funds.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">カテゴリ</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#b84a45] focus:outline-none"
                >
                  <option value="">選択してください</option>
                  {selectableCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* 4. 日付・金額・関係者 */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                {requestType === "dues_payment" || requestType === "entrance_fee"
                  ? "振込日"
                  : requestType === "other_income"
                    ? "入金日"
                    : "支払日"}
              </label>
              <input
                type="date"
                value={occurredDate}
                onChange={(e) => setOccurredDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#b84a45] focus:outline-none"
              />
              <p className="mt-1 text-[10px] text-slate-400">
                受付中年度: {openYears.map((y) => `${y.year}年度`).join(" / ") || "なし"}
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">金額（円）</label>
              <input
                type="number"
                min={1}
                step={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="例: 3000"
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-[#b84a45] focus:outline-none"
              />
              {requestType === "dues_payment" &&
                duesCalc &&
                (selectedMonths.length > 0 || includeEntranceFee) &&
                Number(amount) !==
                  duesCalc.total +
                    (includeEntranceFee && !duesCalc.entrancePaid && !duesCalc.entranceExempt
                      ? (duesCalc.entranceFeeAmount ?? 1000)
                      : 0) && (
                  <p className="mt-1 text-[11px] font-medium text-amber-700">
                    ※自動計算額と異なる金額です。承認時は最も古い未納月から順に充当され、余剰分は次月以降へ繰り越されます。
                  </p>
                )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                {requestType === "other_income"
                  ? "入金元の名称"
                  : requestType === "reimbursement"
                    ? "立替者"
                    : requestType === "transport_fee"
                      ? "請求者（運搬担当者）"
                      : requestType === "direct_payment"
                        ? "支払者・支払先"
                        : "振込名義・氏名"}
              </label>
              <input
                type="text"
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#b84a45] focus:outline-none"
              />
            </div>
          </div>

          {/* 返金方法・振込先口座情報（立替精算・運搬費の申請時） */}
          {(requestType === "reimbursement" || requestType === "transport_fee") && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Landmark className="h-4 w-4 text-[#b84a45]" />
                希望する返金方法
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setPreferredRefundMethod("cash")}
                  className={`rounded-lg border px-3 py-2.5 text-left text-xs transition ${
                    preferredRefundMethod === "cash"
                      ? "border-[#d98c84] bg-[#fff0ee] font-bold text-[#4a1d1f] ring-2 ring-[#ffc6c1]/60"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  }`}
                >
                  <div>現金手渡し</div>
                  <div className="mt-0.5 text-[10px] font-normal text-slate-500">
                    練習時などに会計から現金で受け取る
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setPreferredRefundMethod("bank_transfer")}
                  className={`rounded-lg border px-3 py-2.5 text-left text-xs transition ${
                    preferredRefundMethod === "bank_transfer"
                      ? "border-[#d98c84] bg-[#fff0ee] font-bold text-[#4a1d1f] ring-2 ring-[#ffc6c1]/60"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  }`}
                >
                  <div>振込での返金</div>
                  <div className="mt-0.5 text-[10px] font-normal text-slate-500">
                    指定口座への振込で受け取る（※手数料は申請者負担）
                  </div>
                </button>
              </div>

              {preferredRefundMethod === "bank_transfer" && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <span>振込手数料は申請者負担です。あらかじめご了承ください。</span>
                  </div>
                  <div>
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                      <label className="text-xs font-bold text-slate-700">
                        振込先口座情報（任意）
                      </label>
                      {session?.member.bank_account_info && (
                        <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          アカウント登録済みの口座情報を引き継ぎました
                        </span>
                      )}
                    </div>
                    <textarea
                      rows={2}
                      value={bankAccountInfo}
                      onChange={(e) => setBankAccountInfo(e.target.value)}
                      placeholder="例: 〇〇銀行 〇〇支店 普通 1234567 ヤマダ タロウ（ゆうちょ銀行の場合は店名・預金種目・口座番号も可）"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#b84a45] focus:outline-none"
                    />
                    <p className="mt-1 text-[10px] text-slate-500">
                      ※ 口座情報の入力は任意です。一度入力して申請するとアカウントに紐づけて保存され、次回以降の申請では自動で引き継がれます。
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 5. 内容・備考 */}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">内容・備考</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="例: 2026年4・5月分団費 / 定演用スコア購入 / HoG参加費 など"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#b84a45] focus:outline-none"
            />
          </div>

          {/* 6. 領収書・振込明細画像（スマホカメラ対応） */}
          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700">
              {requestType === "dues_payment" || requestType === "entrance_fee"
                ? "振込明細の画像（スクリーンショット等）"
                : "領収書・レシートの画像"}
            </label>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#f2ada6] bg-[#fff9f8] px-4 py-5 text-center transition hover:border-[#b84a45] hover:bg-[#fff0ee]">
              <div className="flex items-center gap-2 text-[#b84a45]">
                <Camera className="h-5 w-5" />
                <FileUp className="h-5 w-5" />
              </div>
              <span className="mt-1.5 text-xs font-semibold text-slate-700">
                タップして領収書を撮影 / 画像・PDFを選択（複数可・10MBまで）
              </span>
              <span className="mt-0.5 text-[11px] text-slate-400">
                画像は非公開ストレージに安全に保管されます
              </span>
              <input
                type="file"
                accept="image/*,application/pdf"
                multiple
                className="hidden"
                onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              />
            </label>
            {files.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {files.map((f, i) => (
                  <span
                    key={`${f.name}-${i}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-700"
                  >
                    {f.name} ({Math.round(f.size / 1024)}KB)
                  </span>
                ))}
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          {successMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {successMsg}
            </div>
          )}

          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => router.back()}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#ffc6c1] px-6 py-2 text-sm font-bold text-[#4a1d1f] shadow-2xs transition hover:bg-[#f6afa8] disabled:opacity-60"
            >
              {submitting ? "送信中..." : "申請を送信する"}
            </button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}

export default function NewRequestPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-slate-500">読み込み中...</div>}>
      <RequestFormInner />
    </Suspense>
  );
}
