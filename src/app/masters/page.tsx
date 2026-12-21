"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Lock, Plus, Save } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatYen } from "@/lib/domain/fiscal";
import type { Budget, Category, FeePlan, FiscalYear, Fund, FundCarryover, TransactionType } from "@/lib/types";

interface MastersData {
  fiscalYears: FiscalYear[];
  funds: Fund[];
  carryovers: FundCarryover[];
  feePlans: FeePlan[];
  categories: Category[];
  budgets: Budget[];
}

export default function MastersPage() {
  const [tab, setTab] = useState<"years" | "fees" | "categories" | "budgets" | "funds">("years");
  const [data, setData] = useState<MastersData | null>(null);
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [selectedFundId, setSelectedFundId] = useState<string>("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Forms
  const [newYearInput, setNewYearInput] = useState("2027");
  const [carryoverInput, setCarryoverInput] = useState<Record<string, string>>({});
  const [feeForm, setFeeForm] = useState<Omit<FeePlan, "updated_at">>({
    fiscal_year: 2026,
    adult_fee: 3000,
    university_fee: 2500,
    high_school_fee: 1500,
    adult_rental_fee: 3500,
    university_rental_fee: 3000,
    high_school_rental_fee: 2000,
    leave_fee: 500,
    entrance_fee: 1000,
  });
  const [budgetEdits, setBudgetEdits] = useState<Record<string, string>>({});

  // New Category
  const [catType, setCatType] = useState<TransactionType>("expense");
  const [catName, setCatName] = useState("");
  const [catParentId, setCatParentId] = useState("");
  const [catSort, setCatSort] = useState("150");

  // New Fund
  const [fundCode, setFundCode] = useState("");
  const [fundName, setFundName] = useState("");
  const [fundTitle, setFundTitle] = useState("{year}年度 {fund} 会計報告書");
  const [fundCarryText, setFundCarryText] = useState("差引残高 {amount} 円は、精算・保管いたします。");
  const [fundHasCarryover, setFundHasCarryover] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/masters");
    if (res.ok) {
      const d: MastersData = await res.json();
      setData(d);
      if (!selectedFundId && d.funds[0]) setSelectedFundId(d.funds[0].id);

      const fp = d.feePlans.find((f) => f.fiscal_year === selectedYear);
      if (fp) {
        const { updated_at: _, ...rest } = fp;
        setFeeForm(rest);
      } else {
        setFeeForm((prev) => ({ ...prev, fiscal_year: selectedYear }));
      }

      const bMap: Record<string, string> = {};
      for (const b of d.budgets.filter((x) => x.fiscal_year === selectedYear)) {
        bMap[b.category_id] = String(b.amount);
      }
      setBudgetEdits(bMap);

      const cMap: Record<string, string> = {};
      for (const co of d.carryovers.filter((x) => x.fiscal_year === selectedYear)) {
        cMap[co.fund_id] = String(co.amount);
      }
      setCarryoverInput(cMap);
    }
  }, [selectedYear, selectedFundId]);

  useEffect(() => {
    load();
  }, [load]);

  const callAction = async (payload: Record<string, unknown>, okText: string) => {
    setMsg(null);
    const res = await fetch("/api/masters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "保存に失敗しました" });
      return;
    }
    setMsg({ type: "ok", text: okText });
    await load();
  };

  return (
    <AppShell
      title="マスタ・年度管理（過去年度受付開閉）"
      subtitle="年度・繰越・2026年度等の申請受付開閉、料金設定（6区分+休団/入団）、2階層カテゴリ、予算、会計区分（Amour/HoG）"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {[
              { id: "years", label: "年度・過去年度受付・繰越" },
              { id: "fees", label: "料金設定（団費6区分）" },
              { id: "budgets", label: "予算設定" },
              { id: "categories", label: "カテゴリ（2階層）" },
              { id: "funds", label: "会計区分（Amour/HoG）" },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id as typeof tab)}
                className={`rounded-lg px-3.5 py-1.5 font-bold ${
                  tab === t.id ? "bg-[#ffc6c1] text-[#4a1d1f]" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold"
          >
            {(data?.fiscalYears ?? []).map((fy) => (
              <option key={fy.year} value={fy.year}>
                対象年度: {fy.year}年度
              </option>
            ))}
          </select>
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

        {/* TAB 1: 年度・過去年度受付開閉・繰越・年度締め */}
        {data && tab === "years" && (
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-800">年度一覧・過去年度の申請受付の開閉・年度締め</h2>
                <div className="flex items-center gap-2 text-xs">
                  <input
                    type="number"
                    value={newYearInput}
                    onChange={(e) => setNewYearInput(e.target.value)}
                    className="w-24 rounded-lg border border-slate-300 px-2.5 py-1"
                  />
                  <button
                    onClick={() =>
                      callAction(
                        { action: "upsert_fiscal_year", year: Number(newYearInput), accepting_requests: true },
                        `${newYearInput}年度を追加しました`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-[#ffc6c1] px-3 py-1.5 font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    年度を追加
                  </button>
                </div>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {data.fiscalYears.map((fy) => (
                  <div key={fy.year} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <span className="text-sm font-bold text-slate-900">{fy.year}年度</span>
                      <span className="ml-2 text-slate-500">
                        ({fy.start_date} 〜 {fy.end_date})
                      </span>
                      <span
                        className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          fy.status === "closed" ? "bg-slate-200 text-slate-700" : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {fy.status === "closed" ? "締め済み" : "運用中"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {fy.status === "open" && (
                        <>
                          <button
                            onClick={() =>
                              callAction(
                                {
                                  action: "toggle_accepting",
                                  year: fy.year,
                                  accepting_requests: !fy.accepting_requests,
                                },
                                `${fy.year}年度の申請受付を${!fy.accepting_requests ? "受付中" : "停止"}に変更しました`
                              )
                            }
                            className={`rounded-lg border px-3 py-1.5 font-bold ${
                              fy.accepting_requests
                                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                : "border-slate-300 bg-slate-50 text-slate-600"
                            }`}
                          >
                            申請受付: {fy.accepting_requests ? "受付中（クリックで停止）" : "停止中（クリックで開く）"}
                          </button>
                          <button
                            onClick={() => {
                              if (
                                confirm(
                                  `${fy.year}年度の締めを実行しますか？差引残高が翌年度（${fy.year + 1}年度）の前年度繰越金として自動引き継ぎされます。`
                                )
                              ) {
                                callAction(
                                  { action: "close_fiscal_year", year: fy.year },
                                  `${fy.year}年度を締め、翌年度へ繰越金を自動引き継ぎしました`
                                );
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 font-bold text-white hover:bg-amber-700"
                          >
                            <Lock className="h-3.5 w-3.5" />
                            年度締めを実行
                          </button>
                        </>
                      )}
                      {fy.status === "closed" && (
                        <span className="text-[11px] text-slate-400">
                          ※誤って締めた場合は管理者が「システム管理」から解除できます
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 前年度繰越金の初期設定 */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-800">
                {selectedYear}年度 前年度繰越金の設定（Amour 初期設定・修正）
              </h2>
              <div className="space-y-2.5 text-xs">
                {data.funds
                  .filter((f) => f.has_carryover)
                  .map((fund) => (
                    <div key={fund.id} className="flex flex-wrap items-center gap-3">
                      <span className="w-28 font-bold">{fund.name}</span>
                      <input
                        type="number"
                        value={carryoverInput[fund.id] ?? "0"}
                        onChange={(e) =>
                          setCarryoverInput((prev) => ({ ...prev, [fund.id]: e.target.value }))
                        }
                        className="w-40 rounded-lg border border-slate-300 px-3 py-1.5 text-right tabular-nums"
                      />
                      <span>円</span>
                      <button
                        onClick={() =>
                          callAction(
                            {
                              action: "set_carryover",
                              fiscal_year: selectedYear,
                              fund_id: fund.id,
                              amount: Number(carryoverInput[fund.id] || 0),
                            },
                            `${selectedYear}年度 ${fund.name}の前年度繰越金を保存しました`
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#ffc6c1] px-3.5 py-1.5 font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
                      >
                        <Save className="h-3.5 w-3.5" />
                        保存
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: 料金設定（6区分 + 休団費 + 入団費） */}
        {data && tab === "fees" && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 text-sm font-bold text-slate-800">
              {selectedYear}年度 団費・休団費・入団費の料金設定（第6章）
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              {[
                { key: "adult_fee", label: "社会人（月額）" },
                { key: "university_fee", label: "大学生（月額）" },
                { key: "high_school_fee", label: "高校生（月額）" },
                { key: "adult_rental_fee", label: "社会人（借用）（月額）" },
                { key: "university_rental_fee", label: "大学生（借用）（月額）" },
                { key: "high_school_rental_fee", label: "高校生（借用）（月額）" },
                { key: "leave_fee", label: "休団費（月額・区分問わず一律）" },
                { key: "entrance_fee", label: "入団費（一律・報告書名：入団金）" },
              ].map((item) => (
                <div key={item.key}>
                  <label className="mb-1 block font-semibold text-slate-600">{item.label}</label>
                  <input
                    type="number"
                    value={feeForm[item.key as keyof typeof feeForm]}
                    onChange={(e) =>
                      setFeeForm((prev) => ({ ...prev, [item.key]: Number(e.target.value) }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-right font-bold tabular-nums"
                  />
                </div>
              ))}
            </div>
            <div className="mt-4">
              <button
                onClick={() =>
                  callAction(
                    { action: "upsert_fee_plan", feePlan: { ...feeForm, fiscal_year: selectedYear } },
                    `${selectedYear}年度の料金設定を保存しました`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#ffc6c1] px-5 py-2 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
              >
                <Save className="h-4 w-4" />
                {selectedYear}年度の料金設定を保存
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: 予算設定 */}
        {data && tab === "budgets" && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-800">{selectedYear}年度 予算設定</h2>
              <div className="flex items-center gap-2">
                <select
                  value={selectedFundId}
                  onChange={(e) => setSelectedFundId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold"
                >
                  {data.funds.map((f) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
                <button
                  onClick={() => {
                    const entries = data.categories
                      .filter((c) => c.fund_id === selectedFundId)
                      .map((c) => ({ category_id: c.id, amount: Number(budgetEdits[c.id] || 0) }));
                    callAction(
                      { action: "upsert_budgets", fiscal_year: selectedYear, entries },
                      `${selectedYear}年度の予算を保存しました`
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#ffc6c1] px-4 py-1.5 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
                >
                  <Save className="h-3.5 w-3.5" />
                  予算を一括保存
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 text-xs">
              {(["income", "expense"] as const).map((t) => {
                const cats = data.categories.filter((c) => c.fund_id === selectedFundId && c.type === t && c.is_active);
                const parentIdsWithChildren = new Set(cats.filter((c) => c.parent_id).map((c) => c.parent_id!));
                const parentNames = new Map(cats.filter((c) => !c.parent_id).map((c) => [c.id, c.name]));
                const leafCats = cats.filter((c) => !parentIdsWithChildren.has(c.id));
                const sum = leafCats.reduce((s, c) => s + Number(budgetEdits[c.id] || 0), 0);
                return (
                  <div key={t} className="rounded-xl border border-slate-200 p-4">
                    <div className="mb-2 flex items-center justify-between font-bold">
                      <span>{t === "income" ? "収入予算" : "支出予算"}</span>
                      <span className="tabular-nums text-[#b84a45]">合計: {formatYen(sum)}</span>
                    </div>
                    <div className="space-y-1.5">
                      {leafCats.map((c) => (
                        <div key={c.id} className="flex items-center justify-between gap-2">
                          <span className="text-slate-700">
                            {c.parent_id ? `${parentNames.get(c.parent_id)} / ${c.name}` : c.name}
                          </span>
                          <input
                            type="number"
                            value={budgetEdits[c.id] ?? "0"}
                            onChange={(e) =>
                              setBudgetEdits((prev) => ({ ...prev, [c.id]: e.target.value }))
                            }
                            className="w-32 rounded border border-slate-300 px-2 py-1 text-right tabular-nums"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4: カテゴリ（2階層） */}
        {data && tab === "categories" && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-800">カテゴリ管理（大項目・小項目）</h2>
              <select
                value={selectedFundId}
                onChange={(e) => setSelectedFundId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-bold"
              >
                {data.funds.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-5">
              <select value={catType} onChange={(e) => setCatType(e.target.value as TransactionType)} className="rounded border border-slate-300 bg-white px-2 py-1.5">
                <option value="income">収入</option>
                <option value="expense">支出</option>
              </select>
              <select value={catParentId} onChange={(e) => setCatParentId(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1.5">
                <option value="">（大項目として追加）</option>
                {data.categories
                  .filter((c) => c.fund_id === selectedFundId && c.type === catType && !c.parent_id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>親: {p.name}</option>
                  ))}
              </select>
              <input
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="カテゴリ名称"
                className="rounded border border-slate-300 bg-white px-2 py-1.5"
              />
              <input
                type="number"
                value={catSort}
                onChange={(e) => setCatSort(e.target.value)}
                placeholder="並び順"
                className="rounded border border-slate-300 bg-white px-2 py-1.5"
              />
              <button
                onClick={() => {
                  if (!catName.trim()) return;
                  callAction(
                    {
                      action: "upsert_category",
                      category: {
                        fund_id: selectedFundId,
                        type: catType,
                        name: catName,
                        parent_id: catParentId || null,
                        sort_order: Number(catSort || 100),
                        is_active: true,
                      },
                    },
                    `カテゴリ「${catName}」を追加しました`
                  );
                  setCatName("");
                }}
                className="rounded-lg bg-[#ffc6c1] px-3 py-1.5 font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
              >
                追加
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {data.categories
                .filter((c) => c.fund_id === selectedFundId)
                .map((c) => (
                  <div key={c.id} className="flex items-center justify-between py-2">
                    <div>
                      <span className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-bold ${c.type === "income" ? "bg-blue-100 text-blue-800" : "bg-rose-100 text-rose-800"}`}>
                        {c.type === "income" ? "収入" : "支出"}
                      </span>
                      <span className={c.parent_id ? "ml-4 text-slate-600" : "font-bold text-slate-900"}>
                        {c.parent_id ? `└ ${c.name}` : c.name}
                      </span>
                      <span className="ml-2 text-[10px] text-slate-400">順:{c.sort_order}</span>
                    </div>
                    <button
                      onClick={() =>
                        callAction(
                          { action: "upsert_category", category: { ...c, is_active: !c.is_active } },
                          `カテゴリ「${c.name}」を${!c.is_active ? "有効" : "無効"}にしました`
                        )
                      }
                      className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                        c.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      {c.is_active ? "有効" : "無効"}
                    </button>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* TAB 5: 会計区分（Amour / HoG / 新規臨時会計） */}
        {data && tab === "funds" && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs">
            <h2 className="text-sm font-bold text-slate-800">会計区分マスタ（Amour / HoG・臨時会計の追加）</h2>
            <div className="space-y-2">
              {data.funds.map((f) => (
                <div key={f.id} className="rounded-xl border border-slate-200 p-3.5">
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-sm text-slate-900">
                      {f.name} <span className="font-mono text-xs text-slate-400">({f.code})</span>
                    </div>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px]">
                      前年度繰越金: {f.has_carryover ? "あり" : "なし"}
                    </span>
                  </div>
                  <div className="mt-1 text-slate-600">報告書タイトル: {f.report_title_template}</div>
                  <div className="text-slate-600">差引残高文言: {f.carryover_text_template}</div>
                </div>
              ))}
            </div>

            <div className="space-y-2.5 rounded-xl bg-slate-50 p-4">
              <div className="font-bold text-slate-700">新しい会計区分（臨時演奏会等）を追加</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input value={fundCode} onChange={(e) => setFundCode(e.target.value)} placeholder="コード（半角英数字 例: joint2028）" className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                <input value={fundName} onChange={(e) => setFundName(e.target.value)} placeholder="名称（例: 2028合同演奏会）" className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                <input value={fundTitle} onChange={(e) => setFundTitle(e.target.value)} placeholder="報告書タイトルテンプレート" className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                <input value={fundCarryText} onChange={(e) => setFundCarryText(e.target.value)} placeholder="差引残高文言テンプレート" className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
              </div>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={fundHasCarryover} onChange={(e) => setFundHasCarryover(e.target.checked)} />
                前年度繰越金を引き継ぐ
              </label>
              <button
                onClick={() => {
                  if (!fundCode.trim() || !fundName.trim()) return;
                  callAction(
                    {
                      action: "upsert_fund",
                      fund: {
                        code: fundCode,
                        name: fundName,
                        report_title_template: fundTitle,
                        carryover_text_template: fundCarryText,
                        has_carryover: fundHasCarryover,
                      },
                    },
                    `会計区分「${fundName}」を追加しました`
                  );
                  setFundCode("");
                  setFundName("");
                }}
                className="rounded-lg bg-[#ffc6c1] px-4 py-1.5 font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
              >
                会計区分を追加
              </button>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
