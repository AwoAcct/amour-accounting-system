"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  CheckSquare,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  User,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { REQUEST_STATUS_LABELS, REQUEST_TYPE_LABELS } from "@/lib/constants";
import { formatYen, getDefaultFiscalYear } from "@/lib/domain/fiscal";
import type { BalancesSummary } from "@/lib/domain/financials";
import type { RequestStatus, RequestType } from "@/lib/types";

interface RequestItem {
  id: string;
  request_type: RequestType;
  occurred_date: string;
  amount: number;
  status: RequestStatus;
  description: string;
}

export default function HomePage() {
  const { session, counts, fiscalYears } = useAuth();
  const [balances, setBalances] = useState<BalancesSummary | null>(null);
  const [myRequests, setMyRequests] = useState<RequestItem[]>([]);
  const [myUnpaid, setMyUnpaid] = useState<number>(0);

  const currentYear = getDefaultFiscalYear(fiscalYears);

  useEffect(() => {
    if (!session) return;
    fetch("/api/requests?scope=mine")
      .then((r) => r.json())
      .then((d) => setMyRequests((d.requests ?? []).slice(0, 5)))
      .catch(() => {});

    fetch(`/api/dues?mine=1&fiscalYear=${currentYear}`)
      .then((r) => r.json())
      .then((d) => setMyUnpaid(d.matrix?.[0]?.totalUnpaid ?? 0))
      .catch(() => {});

    if (session.permissions.view_financials) {
      fetch(`/api/financials?fiscalYear=${currentYear}`)
        .then((r) => r.json())
        .then((d) => setBalances(d.balances ?? null))
        .catch(() => {});
    }
  }, [session, currentYear]);

  const member = session?.member;
  const permissions = session?.permissions;

  return (
    <AppShell title="ホーム" subtitle={member ? `ようこそ、${member.name} さん（${currentYear}年度）` : ""}>
      {session && member && permissions && (
      <div className="space-y-6">
        {/* 残高サマリー（収支閲覧権限がある場合：第7章 Amour残高 / HoG残高 / 合算残高） */}
        {permissions.view_financials && balances && (
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-700">{currentYear}年度 残高状況（口座合算）</h2>
              <Link href="/financials" className="text-xs font-semibold text-[#b84a45] hover:underline">
                収支表を詳しく見る →
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {balances.funds.map((f) => (
                <div key={f.fundId} className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div className="text-xs font-semibold text-slate-500">{f.name} 残高</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {formatYen(f.balance)}
                  </div>
                  <div className="mt-1.5 flex gap-3 text-[11px] text-slate-500 tabular-nums">
                    <span>収入: {formatYen(f.income + f.carryover)}</span>
                    <span>支出: {formatYen(f.expense)}</span>
                  </div>
                </div>
              ))}
              <div className="rounded-xl border border-[#f2ada6] bg-[#ffc6c1] p-4 text-[#4a1d1f] shadow-2xs">
                <div className="text-xs font-semibold text-[#7c3b3d]">合算残高（口座残高と一致）</div>
                <div className="mt-1 text-2xl font-bold tabular-nums">
                  {formatYen(balances.combinedBalance)}
                </div>
                <div className="mt-1.5 text-[11px] text-[#7c3b3d]">
                  全会計区分の帳簿合計
                </div>
              </div>
            </div>
          </section>
        )}

        {/* クイックアクション */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Link
            href="/requests/new"
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-[#f2ada6]"
          >
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-[#fff0ee] p-2.5 text-[#b84a45]">
                <FilePlus2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-slate-900">新しく申請する</div>
                <div className="text-xs text-slate-500">団費・立替精算・入金報告</div>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-400" />
          </Link>

          <Link
            href="/mypage"
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-[#f2ada6]"
          >
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-emerald-50 p-2.5 text-emerald-700">
                <User className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-slate-900">マイページ</div>
                <div className="text-xs text-slate-500">
                  {myUnpaid > 0 ? `未納団費: ${formatYen(myUnpaid)}` : "団費納入状況・PW変更"}
                </div>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-400" />
          </Link>

          {permissions.approve_requests && (
            <Link
              href="/approvals"
              className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/70 p-4 shadow-2xs transition hover:border-amber-400"
            >
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-amber-100 p-2.5 text-amber-800">
                  <CheckSquare className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">承認待ちを確認</div>
                  <div className="text-xs font-semibold text-amber-800">
                    {counts.pendingRequests} 件の未承認申請
                  </div>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-amber-700" />
            </Link>
          )}

          {permissions.manage_transactions && (
            <Link
              href="/refunds"
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-[#f2ada6]"
            >
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-rose-50 p-2.5 text-rose-700">
                  <Wallet className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">未返金一覧</div>
                  <div className="text-xs text-slate-500">
                    返金待ち {counts.unrefunded} 件
                  </div>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </Link>
          )}

          {permissions.view_dues_matrix && !permissions.approve_requests && (
            <Link
              href="/dues"
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-[#f2ada6]"
            >
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-indigo-50 p-2.5 text-indigo-700">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">団費集金名簿</div>
                  <div className="text-xs text-slate-500">月別納入状況を確認</div>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </Link>
          )}

          {permissions.export_reports && (
            <Link
              href="/reports"
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-[#f2ada6]"
            >
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-slate-100 p-2.5 text-slate-700">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">会計報告書（PDF・Excel）</div>
                  <div className="text-xs text-slate-500">Amour / HoG 出力</div>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </Link>
          )}

          {permissions.view_financials && (
            <Link
              href="/financials"
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-[#f2ada6]"
            >
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-sky-50 p-2.5 text-sky-700">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">収支表・月別/年度比較</div>
                  <div className="text-xs text-slate-500">予算対実績・推移グラフ</div>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </Link>
          )}
        </section>

        {/* 自分の最近の申請 */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-800">自分の最近の申請</h2>
            <Link href="/mypage" className="text-xs font-semibold text-[#b84a45] hover:underline">
              すべて見る →
            </Link>
          </div>
          {myRequests.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">まだ申請はありません</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {myRequests.map((r) => (
                <div key={r.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <div className="font-medium text-slate-800">
                      {REQUEST_TYPE_LABELS[r.request_type]}
                    </div>
                    <div className="text-xs text-slate-500">
                      {r.occurred_date} {r.description ? `・${r.description}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums">{formatYen(r.amount)}</span>
                    <StatusBadge status={r.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      )}
    </AppShell>
  );
}

function StatusBadge({ status }: { status: RequestStatus }) {
  const styles: Record<RequestStatus, string> = {
    pending: "bg-amber-100 text-amber-800",
    approved: "bg-emerald-100 text-emerald-800",
    rejected: "bg-rose-100 text-rose-800",
    cancelled: "bg-slate-200 text-slate-600",
  };
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${styles[status]}`}>
      {REQUEST_STATUS_LABELS[status]}
    </span>
  );
}
