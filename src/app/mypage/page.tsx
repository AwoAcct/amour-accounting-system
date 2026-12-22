"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, KeyRound, Landmark, RotateCcw, ShieldCheck, Wallet } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { REQUEST_STATUS_LABELS, REQUEST_TYPE_LABELS } from "@/lib/constants";
import type { MemberDuesMatrixRow } from "@/lib/domain/dues";
import { formatMonthShort, formatYen, getDefaultFiscalYear } from "@/lib/domain/fiscal";
import type { RequestStatus, RequestType } from "@/lib/types";

interface MyRequestItem {
  id: string;
  request_type: RequestType;
  occurred_date: string;
  amount: number;
  fund_id: string;
  fund_name: string;
  category_id: string | null;
  category_name: string;
  target_months: string[];
  counterparty: string;
  description: string;
  status: RequestStatus;
  approver_name: string | null;
  approver_comment: string | null;
  is_self_approval: boolean;
}

interface MyTxItem {
  id: string;
  amount: number;
  refund_status: string;
  memo: string;
  transaction_date: string;
}

export default function MyPage() {
  const { session, fiscalYears, refresh } = useAuth();
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [requests, setRequests] = useState<MyRequestItem[]>([]);
  const [duesRow, setDuesRow] = useState<MemberDuesMatrixRow | null>(null);
  const [unrefundedTxs, setUnrefundedTxs] = useState<MyTxItem[]>([]);

  // Password change
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwMsg, setPwMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // TOTP 2FA setup
  const [totpSetup, setTotpSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [totpMsg, setTotpMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Bank account info (linked to member account for reimbursements)
  const [bankAccountInfo, setBankAccountInfo] = useState("");
  const [bankMsg, setBankMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (session?.member) {
      setBankAccountInfo(session.member.bank_account_info ?? "");
    }
  }, [session?.member]);

  useEffect(() => {
    if (fiscalYears.length > 0) setSelectedYear(getDefaultFiscalYear(fiscalYears));
  }, [fiscalYears]);

  const loadData = useCallback(async () => {
    const [reqRes, duesRes, txRes] = await Promise.all([
      fetch("/api/requests?scope=mine"),
      fetch(`/api/dues?mine=1&fiscalYear=${selectedYear}`),
      fetch("/api/transactions?mine=1&refundStatus=pending_refund"),
    ]);
    if (reqRes.ok) {
      const d = await reqRes.json();
      setRequests(d.requests ?? []);
    }
    if (duesRes.ok) {
      const d = await duesRes.json();
      setDuesRow(d.matrix?.[0] ?? null);
    }
    if (txRes.ok) {
      const d = await txRes.json();
      setUnrefundedTxs(d.transactions ?? []);
    }
  }, [selectedYear]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword !== confirmPassword) {
      setPwMsg({ type: "err", text: "新しいパスワード（確認）が一致しません" });
      return;
    }
    const res = await fetch("/api/auth/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      setPwMsg({ type: "err", text: data.error || "変更に失敗しました" });
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPwMsg({ type: "ok", text: "パスワードを変更しました" });
    await refresh();
  };

  const startTotpSetup = async () => {
    setTotpMsg(null);
    const res = await fetch("/api/auth/totp");
    if (res.ok) {
      const d = await res.json();
      setTotpSetup({ secret: d.secret, qrDataUrl: d.qrDataUrl });
    }
  };

  const confirmTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!totpSetup) return;
    setTotpMsg(null);
    const res = await fetch("/api/auth/totp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: totpSetup.secret, code: totpCode }),
    });
    const d = await res.json();
    if (!res.ok) {
      setTotpMsg({ type: "err", text: d.error || "設定に失敗しました" });
      return;
    }
    setTotpSetup(null);
    setTotpCode("");
    setTotpMsg({ type: "ok", text: "二要素認証を有効化しました" });
    await refresh();
  };

  const disableTotp = async () => {
    if (!confirm("二要素認証を無効にしますか？")) return;
    const res = await fetch("/api/auth/totp", { method: "DELETE" });
    if (res.ok) {
      setTotpMsg({ type: "ok", text: "二要素認証を無効化しました" });
      await refresh();
    }
  };

  const handleSaveBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBankMsg(null);
    const res = await fetch("/api/auth/bank-account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bank_account_info: bankAccountInfo }),
    });
    const d = await res.json();
    if (!res.ok) {
      setBankMsg({ type: "err", text: d.error || "保存に失敗しました" });
      return;
    }
    setBankMsg({ type: "ok", text: "振込先口座情報を保存しました（次回の立替・運搬費申請から自動で引き継がれます）" });
    await refresh();
  };

  const unrefundedTotal = unrefundedTxs.reduce((s, t) => s + t.amount, 0);

  return (
    <AppShell title="マイページ" subtitle="自分の申請履歴・団費納入状況・未返金額・セキュリティ設定">
      {session && (
      <div className="space-y-6">
        {/* サマリーカード */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="text-xs font-semibold text-slate-500">あなたの団員情報</div>
            <div className="mt-1 text-base font-bold text-slate-900">
              {session.member.name}（{session.member.part}）
            </div>
            <div className="mt-1 text-xs text-slate-500">
              ID: {session.member.login_id} ／ 役職: {session.member.role} ／ 区分:{" "}
              {duesRow?.currentCategory ?? "-"}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="text-xs font-semibold text-slate-500">{selectedYear}年度 団費未納額</div>
            <div
              className={`mt-1 text-2xl font-bold tabular-nums ${
                (duesRow?.totalUnpaid ?? 0) > 0 ? "text-rose-600" : "text-emerald-700"
              }`}
            >
              {formatYen(duesRow?.totalUnpaid ?? 0)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              納入済: {formatYen(duesRow?.totalPaid ?? 0)} ／ 請求計: {formatYen(duesRow?.totalExpected ?? 0)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
              <Wallet className="h-3.5 w-3.5" />
              未返金の立替精算額
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
              {formatYen(unrefundedTotal)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              返金待ち {unrefundedTxs.length} 件
            </div>
          </div>
        </div>

        {/* 自分の団費納入状況 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-800">自分の団費納入状況</h2>
            <div className="flex items-center gap-2">
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold"
              >
                {fiscalYears.map((fy) => (
                  <option key={fy.year} value={fy.year}>
                    {fy.year}年度
                  </option>
                ))}
              </select>
              <Link
                href="/requests/new?type=dues_payment"
                className="rounded-lg bg-[#ffc6c1] px-3 py-1.5 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
              >
                団費を申請する
              </Link>
            </div>
          </div>

          {duesRow && (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
              {duesRow.months.map((m) => {
                const bg =
                  m.state === "exempt"
                    ? "border-slate-400 bg-slate-300/85 text-slate-900"
                    : m.state === "paid"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : m.state === "pending"
                        ? "border-amber-300 bg-amber-50 text-amber-900"
                        : m.state === "unpaid"
                          ? "border-rose-200 bg-rose-50 text-rose-800"
                          : m.state === "on_leave_paid"
                            ? "border-sky-200 bg-sky-50 text-sky-800"
                            : m.state === "on_leave_pending"
                              ? "border-amber-300 bg-amber-50 text-amber-900"
                              : m.state === "on_leave_unpaid"
                                ? "border-purple-200 bg-purple-50 text-purple-800"
                                : "border-slate-100 bg-slate-50 text-slate-400";
                return (
                  <div key={m.month} className={`rounded-lg border p-2 text-center ${bg}`}>
                    <div className="text-xs font-bold">{formatMonthShort(m.month)}</div>
                    <div className="mt-0.5 text-[10px] font-semibold">
                      {m.state === "exempt"
                        ? "免除"
                        : m.state === "paid"
                          ? "納入済"
                          : m.state === "pending"
                            ? "承認待ち"
                            : m.state === "unpaid"
                              ? "未納"
                              : m.state === "on_leave_paid"
                                ? "休団済"
                                : m.state === "on_leave_pending"
                                  ? "休団待"
                                  : m.state === "on_leave_unpaid"
                                    ? "休団未納"
                                    : "対象外"}
                    </div>
                    <div className="mt-0.5 text-[10px] tabular-nums">
                      {m.state === "exempt"
                        ? "¥0"
                        : !m.applicable
                          ? "-"
                          : m.paidAmount > 0 && m.remainingAmount > 0
                            ? `済${formatYen(m.paidAmount)} / 残${formatYen(m.remainingAmount)}`
                            : formatYen(m.paidAmount || m.expectedAmount)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 自分の申請履歴 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-800">自分の申請履歴</h2>
            <Link
              href="/requests/new"
              className="text-xs font-semibold text-[#b84a45] hover:underline"
            >
              + 新規申請
            </Link>
          </div>
          {requests.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">申請履歴はまだありません</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">日付</th>
                    <th className="py-2 pr-3">種別</th>
                    <th className="py-2 pr-3">カテゴリ / 対象月</th>
                    <th className="py-2 pr-3 text-right">金額</th>
                    <th className="py-2 pr-3">状態</th>
                    <th className="py-2 pr-3">コメント / 操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {requests.map((r) => {
                    const resubmitUrl = `/requests/new?resubmit=${r.id}&type=${r.request_type}&date=${r.occurred_date}&amount=${r.amount}&fundId=${r.fund_id}&categoryId=${r.category_id ?? ""}&counterparty=${encodeURIComponent(r.counterparty)}&description=${encodeURIComponent(r.description)}&months=${r.target_months.join(",")}`;
                    return (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3 whitespace-nowrap">{r.occurred_date}</td>
                        <td className="py-2.5 pr-3 font-medium">{REQUEST_TYPE_LABELS[r.request_type]}</td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {r.target_months.length > 0 ? r.target_months.join(", ") : r.category_name}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                          {formatYen(r.amount)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              r.status === "approved"
                                ? "bg-emerald-100 text-emerald-800"
                                : r.status === "rejected"
                                  ? "bg-rose-100 text-rose-800"
                                  : r.status === "cancelled"
                                    ? "bg-slate-200 text-slate-600"
                                    : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {REQUEST_STATUS_LABELS[r.status]}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex flex-wrap items-center gap-2">
                            {r.approver_comment && (
                              <span className="text-slate-600">{r.approver_comment}</span>
                            )}
                            {r.status === "rejected" && (
                              <Link
                                href={resubmitUrl}
                                className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                              >
                                <RotateCcw className="h-3 w-3" />
                                再提出する
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* パスワード変更 & 二要素認証 */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-800">
              <KeyRound className="h-4 w-4 text-[#b84a45]" />
              パスワードの変更
            </h2>
            <form onSubmit={handlePasswordChange} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">現在のパスワード</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">新しいパスワード</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">新しいパスワード（確認）</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              {pwMsg && (
                <div
                  className={`rounded-lg px-3 py-2 text-xs font-medium ${
                    pwMsg.type === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"
                  }`}
                >
                  {pwMsg.text}
                </div>
              )}
              <button
                type="submit"
                className="rounded-lg bg-[#ffc6c1] px-4 py-2 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
              >
                パスワードを更新
              </button>
            </form>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-800">
              <ShieldCheck className="h-4 w-4 text-[#b84a45]" />
              二要素認証（認証アプリ / TOTP）
            </h2>
            <p className="mb-4 text-xs text-slate-500">
              Google Authenticator や Microsoft Authenticator 等の認証アプリでログイン保護を強化できます（会計・会計補佐・管理者に推奨）。
            </p>

            {session.member.totp_enabled ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4" />
                  二要素認証は有効です
                </div>
                <button
                  onClick={disableTotp}
                  className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  二要素認証を無効にする
                </button>
              </div>
            ) : !totpSetup ? (
              <button
                onClick={startTotpSetup}
                className="rounded-lg bg-[#ffc6c1] px-4 py-2 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
              >
                二要素認証を設定する
              </button>
            ) : (
              <form onSubmit={confirmTotp} className="space-y-3">
                <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={totpSetup.qrDataUrl} alt="TOTP QR Code" className="h-40 w-40 rounded bg-white p-1" />
                  <p className="mt-2 text-[11px] text-slate-500">
                    手動入力キー: <code className="font-mono font-bold text-slate-800">{totpSetup.secret}</code>
                  </p>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    認証アプリに表示された6桁コードを入力
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    required
                    placeholder="000000"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-base tracking-widest"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="rounded-lg bg-[#ffc6c1] px-4 py-2 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
                  >
                    有効化する
                  </button>
                  <button
                    type="button"
                    onClick={() => setTotpSetup(null)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-600"
                  >
                    キャンセル
                  </button>
                </div>
              </form>
            )}

            {totpMsg && (
              <div
                className={`mt-3 rounded-lg px-3 py-2 text-xs font-medium ${
                  totpMsg.type === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"
                }`}
              >
                {totpMsg.text}
              </div>
            )}
          </section>
        </div>

        {/* 振込先口座情報（立替精算・運搬費返金用） */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <h2 className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-800">
            <Landmark className="h-4 w-4 text-[#b84a45]" />
            返金用 振込先口座情報（任意）
          </h2>
          <p className="mb-3 text-xs text-slate-500">
            立替精算や運搬費の返金で「振込」を選択した際に使用される口座情報です。一度登録しておくと、次回以降の申請で入力を省略できます（※振込手数料は申請者負担となります）。
          </p>
          <form onSubmit={handleSaveBankAccount} className="space-y-3">
            <textarea
              rows={2}
              value={bankAccountInfo}
              onChange={(e) => setBankAccountInfo(e.target.value)}
              placeholder="例: 〇〇銀行 〇〇支店 普通 1234567 ヤマダ タロウ（ゆうちょ銀行の場合は店名・預金種目・口座番号も可）"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {bankMsg && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-medium ${
                  bankMsg.type === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"
                }`}
              >
                {bankMsg.text}
              </div>
            )}
            <button
              type="submit"
              className="rounded-lg bg-[#ffc6c1] px-4 py-2 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
            >
              口座情報を保存
            </button>
          </form>
        </section>
      </div>
      )}
    </AppShell>
  );
}
