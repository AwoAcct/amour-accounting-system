"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, FileSpreadsheet, Save } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import type { FinancialReportData } from "@/lib/domain/financials";
import { formatDateJp, formatReportAmount } from "@/lib/domain/fiscal";
import type { FiscalYear, Fund } from "@/lib/types";

export default function ReportsPage() {
  const [fiscalYears, setFiscalYears] = useState<FiscalYear[]>([]);
  const [funds, setFunds] = useState<Fund[]>([]);
  const [fiscalYear, setFiscalYear] = useState<number>(2026);
  const [fundId, setFundId] = useState<string>("");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");

  const [report, setReport] = useState<FinancialReportData | null>(null);
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string>("");

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ fiscalYear: String(fiscalYear) });
    if (fundId) qs.set("fundId", fundId);
    if (startDate) qs.set("startDate", startDate);
    if (endDate) qs.set("endDate", endDate);

    const res = await fetch(`/api/reports?${qs.toString()}`);
    if (res.ok) {
      const d = await res.json();
      setFiscalYears(d.fiscalYears ?? []);
      setFunds(d.funds ?? []);
      if (!fundId && d.funds?.[0]) setFundId(d.funds[0].id);
      const rep: FinancialReportData = d.report;
      setReport(rep);
      const nextNotes: Record<string, string> = {};
      for (const r of [...rep.incomeRows, ...rep.expenseRows]) {
        nextNotes[r.categoryId] = r.note;
      }
      setNotesMap(nextNotes);
    }
  }, [fiscalYear, fundId, startDate, endDate]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveNotes = async () => {
    if (!report) return;
    setMsg("");
    const notes = Object.entries(notesMap).map(([category_id, note]) => ({ category_id, note }));
    const res = await fetch("/api/reports", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fiscalYear, fundId: report.fund.id, notes }),
    });
    if (res.ok) {
      setMsg("報告書の備考を保存しました");
      await load();
    }
  };

  const buildExportUrl = (kind: "pdf" | "excel") => {
    const qs = new URLSearchParams({ fiscalYear: String(fiscalYear) });
    if (report?.fund.id) qs.set("fundId", report.fund.id);
    if (startDate) qs.set("startDate", startDate);
    if (endDate) qs.set("endDate", endDate);
    return `/api/reports/${kind}?${qs.toString()}`;
  };

  const pdfUrl = buildExportUrl("pdf");
  const excelUrl = buildExportUrl("excel");

  const saveNotesSilently = async () => {
    if (!report) return;
    const notes = Object.entries(notesMap).map(([category_id, note]) => ({ category_id, note }));
    await fetch("/api/reports", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fiscalYear, fundId: report.fund.id, notes }),
    });
  };

  const isHog = report?.fund.code === "hog";

  return (
    <AppShell
      title="会計報告書（PDF／Excel出力）"
      subtitle="参考資料様式（A4縦・モノクロ・△マイナス表記・収入=決算−予算／支出=予算−決算・署名欄付）でAmour／HoGそれぞれ出力"
    >
      <div className="space-y-4">
        {/* 条件指定バー */}
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1 block font-bold text-slate-600">会計区分</label>
              <select
                value={fundId}
                onChange={(e) => {
                  setFundId(e.target.value);
                  setStartDate("");
                  setEndDate("");
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-bold"
              >
                {funds.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}（{f.code === "amour" ? "本団会計・HoG含めず" : "別会計"}）
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-bold text-slate-600">年度</label>
              <select
                value={fiscalYear}
                onChange={(e) => {
                  setFiscalYear(Number(e.target.value));
                  setStartDate("");
                  setEndDate("");
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-bold"
              >
                {fiscalYears.map((fy) => (
                  <option key={fy.year} value={fy.year}>
                    {fy.year}年度
                  </option>
                ))}
              </select>
            </div>
            {isHog && (
              <div>
                <label className="mb-1 block font-bold text-slate-600">開始日（HoG任意指定）</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block font-bold text-slate-600">
                終了日（年度途中で「暫定」表示）
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleSaveNotes}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 font-bold text-slate-700 hover:bg-slate-50"
            >
              <Save className="h-4 w-4" />
              備考を保存
            </button>
            <a
              href={excelUrl}
              onClick={saveNotesSilently}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 font-bold text-white hover:bg-slate-900"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Excelを出力（.xlsx）
            </a>
            <a
              href={pdfUrl}
              onClick={saveNotesSilently}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#ffc6c1] px-5 py-2 font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
            >
              <Download className="h-4 w-4" />
              PDFを出力（A4縦）
            </a>
          </div>
        </div>

        {msg && (
          <div className="rounded-xl bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
            {msg}
          </div>
        )}

        {/* 報告書プレビュー（図3準拠・モノクロ様式・備考インライン編集＋取引からの候補表示） */}
        {report && (
          <div className="mx-auto max-w-4xl rounded-2xl border border-neutral-400 bg-white p-6 text-neutral-900 shadow-sm sm:p-8">
            <div className="border-b-2 border-neutral-900 pb-3 text-center">
              <h2 className="text-xl font-bold text-neutral-900">
                {report.title}
                {report.isProvisional && (
                  <span className="ml-2 rounded border border-neutral-500 bg-neutral-100 px-2 py-0.5 text-xs text-neutral-800">
                    暫定
                  </span>
                )}
              </h2>
              <p className="mt-1 text-xs text-neutral-600">
                報告期間：{formatDateJp(report.startDate)}〜{formatDateJp(report.endDate)}
              </p>
            </div>

            {/* 収入の部 */}
            <div className="mt-6">
              <table className="w-full border-collapse border border-neutral-500 text-xs tabular-nums">
                <thead>
                  <tr className="bg-neutral-800 text-white">
                    <th className="border border-neutral-500 px-2.5 py-2 text-left">収入の部（単位：円）</th>
                    <th className="w-24 border border-neutral-500 px-2.5 py-2 text-right">予算額</th>
                    <th className="w-24 border border-neutral-500 px-2.5 py-2 text-right">決算額</th>
                    <th className="w-24 border border-neutral-500 px-2.5 py-2 text-right">差額</th>
                    <th className="w-60 border border-neutral-500 px-2.5 py-2 text-left">備考（編集可）</th>
                  </tr>
                </thead>
                <tbody>
                  {report.incomeRows.map((r, idx) => (
                    <tr key={r.categoryId} className={idx % 2 === 1 ? "bg-neutral-50" : "bg-white"}>
                      <td className="border border-neutral-400 px-2.5 py-1.5 font-medium">
                        {r.minorName ? `${r.majorName} / ${r.minorName}` : r.majorName}
                      </td>
                      <td className="border border-neutral-400 px-2.5 py-1.5 text-right">{formatReportAmount(r.budget)}</td>
                      <td className="border border-neutral-400 px-2.5 py-1.5 text-right">{formatReportAmount(r.actual)}</td>
                      <td className="border border-neutral-400 px-2.5 py-1.5 text-right">
                        {formatReportAmount(r.variance)}
                      </td>
                      <td className="border border-neutral-400 px-2 py-1">
                        <input
                          type="text"
                          value={notesMap[r.categoryId] ?? ""}
                          onChange={(e) => setNotesMap((prev) => ({ ...prev, [r.categoryId]: e.target.value }))}
                          placeholder="備考を入力..."
                          className="w-full rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs hover:border-neutral-400 focus:border-neutral-800 focus:outline-none"
                        />
                        {r.suggestedNotes.length > 0 && (
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {r.suggestedNotes.map((s) => (
                              <button
                                key={s}
                                type="button"
                                onClick={() =>
                                  setNotesMap((prev) => ({
                                    ...prev,
                                    [r.categoryId]: prev[r.categoryId] ? `${prev[r.categoryId]}、${s}` : s,
                                  }))
                                }
                                className="rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] text-neutral-700 hover:bg-neutral-300"
                              >
                                +{s}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-neutral-200 font-bold text-neutral-900">
                    <td className="border border-neutral-500 px-2.5 py-2">収入合計</td>
                    <td className="border border-neutral-500 px-2.5 py-2 text-right">{formatReportAmount(report.incomeBudgetTotal)}</td>
                    <td className="border border-neutral-500 px-2.5 py-2 text-right">{formatReportAmount(report.incomeActualTotal)}</td>
                    <td className="border border-neutral-500 px-2.5 py-2 text-right">{formatReportAmount(report.incomeVarianceTotal)}</td>
                    <td className="border border-neutral-500 px-2.5 py-2" />
                  </tr>
                </tbody>
              </table>
            </div>

            {/* 支出の部（大項目・小項目の2列） */}
            <div className="mt-6">
              <table className="w-full border-collapse border border-neutral-500 text-xs tabular-nums">
                <thead>
                  <tr className="bg-neutral-800 text-white">
                    <th colSpan={2} className="border border-neutral-500 px-2.5 py-2 text-left">
                      支出の部（単位：円）
                    </th>
                    <th className="w-24 border border-neutral-500 px-2.5 py-2 text-right">予算額</th>
                    <th className="w-24 border border-neutral-500 px-2.5 py-2 text-right">決算額</th>
                    <th className="w-24 border border-neutral-500 px-2.5 py-2 text-right">差額</th>
                    <th className="w-60 border border-neutral-500 px-2.5 py-2 text-left">備考（編集可）</th>
                  </tr>
                </thead>
                <tbody>
                  {report.expenseRows.map((r, idx) => (
                    <tr key={r.categoryId} className={idx % 2 === 1 ? "bg-neutral-50" : "bg-white"}>
                      {r.minorName ? (
                        <>
                          <td className="w-28 border border-neutral-400 bg-neutral-100 px-2.5 py-1.5 font-medium">
                            {r.majorName}
                          </td>
                          <td className="border border-neutral-400 px-2.5 py-1.5">{r.minorName}</td>
                        </>
                      ) : (
                        <td colSpan={2} className="border border-neutral-400 px-2.5 py-1.5 font-medium">
                          {r.majorName}
                        </td>
                      )}
                      <td className="border border-neutral-400 px-2.5 py-1.5 text-right">{formatReportAmount(r.budget)}</td>
                      <td className="border border-neutral-400 px-2.5 py-1.5 text-right">{formatReportAmount(r.actual)}</td>
                      <td className="border border-neutral-400 px-2.5 py-1.5 text-right">
                        {formatReportAmount(r.variance)}
                      </td>
                      <td className="border border-neutral-400 px-2 py-1">
                        <input
                          type="text"
                          value={notesMap[r.categoryId] ?? ""}
                          onChange={(e) => setNotesMap((prev) => ({ ...prev, [r.categoryId]: e.target.value }))}
                          placeholder="備考を入力..."
                          className="w-full rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs hover:border-neutral-400 focus:border-neutral-800 focus:outline-none"
                        />
                        {r.suggestedNotes.length > 0 && (
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {r.suggestedNotes.map((s) => (
                              <button
                                key={s}
                                type="button"
                                onClick={() =>
                                  setNotesMap((prev) => ({
                                    ...prev,
                                    [r.categoryId]: prev[r.categoryId] ? `${prev[r.categoryId]}、${s}` : s,
                                  }))
                                }
                                className="rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] text-neutral-700 hover:bg-neutral-300"
                              >
                                +{s}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-neutral-200 font-bold text-neutral-900">
                    <td colSpan={2} className="border border-neutral-500 px-2.5 py-2">
                      支出合計
                    </td>
                    <td className="border border-neutral-500 px-2.5 py-2 text-right">{formatReportAmount(report.expenseBudgetTotal)}</td>
                    <td className="border border-neutral-500 px-2.5 py-2 text-right">{formatReportAmount(report.expenseActualTotal)}</td>
                    <td className="border border-neutral-500 px-2.5 py-2 text-right">{formatReportAmount(report.expenseVarianceTotal)}</td>
                    <td className="border border-neutral-500 px-2.5 py-2" />
                  </tr>
                </tbody>
              </table>
            </div>

            {/* 差引残高 & 署名欄プレビュー */}
            <div className="mt-5 space-y-4 text-xs text-neutral-900">
              <div className="rounded border border-neutral-800 bg-neutral-100 px-4 py-2.5 text-sm font-bold text-neutral-900">
                {report.carryoverStatement}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <span>上記のとおり、報告いたします。</span>
                <span>年　　月　　日　　{report.fund.signature_config.treasurerLabel} ＿＿＿＿＿＿＿＿＿＿</span>
              </div>
              <div className="pt-1">{report.fund.signature_config.auditorTitle}</div>
              <div className="flex flex-wrap gap-8 pt-1">
                {report.fund.signature_config.auditorLabels.map((lbl, idx) => (
                  <span key={idx}>{lbl} ＿＿＿＿＿＿＿＿＿＿</span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
