"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ClipboardCheck,
  Database,
  Download,
  Mail,
  RotateCcw,
  Save,
  Upload,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { HANDOVER_CHECKLIST_ITEMS } from "@/lib/constants";
import { getDefaultFiscalYear } from "@/lib/domain/fiscal";
import type { AuditLog, FiscalYear, SystemSettings } from "@/lib/types";

interface AdminData {
  isAdmin: boolean;
  storageMode: "supabase" | "local";
  auditLogs: AuditLog[];
  settings: SystemSettings;
  fiscalYears: FiscalYear[];
  approverEmails: Array<{ id: string; name: string; role: string; notification_email: string | null }>;
}

export default function AdminPage() {
  const [data, setData] = useState<AdminData | null>(null);
  const [exportYear, setExportYear] = useState<number>(2026);
  const [selfOnly, setSelfOnly] = useState<boolean>(false);
  const [actionFilter, setActionFilter] = useState<string>("");

  const [maintEnabled, setMaintEnabled] = useState(false);
  const [maintMessage, setMaintMessage] = useState("");
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [mailFrom, setMailFrom] = useState("");
  const [testEmailTo, setTestEmailTo] = useState("");
  const [checklist, setChecklist] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin");
    if (res.ok) {
      const d: AdminData = await res.json();
      setData(d);
      setMaintEnabled(d.settings.maintenance_mode.enabled);
      setMaintMessage(d.settings.maintenance_mode.message);
      setEmailEnabled(d.settings.email_notifications.enabled);
      setMailFrom(d.settings.email_notifications.from);
      setChecklist(d.settings.handover_checklist ?? {});
      if (d.fiscalYears.length > 0) setExportYear(getDefaultFiscalYear(d.fiscalYears));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveSettings = async (patch: Partial<SystemSettings>, okText: string) => {
    setMsg(null);
    const res = await fetch("/api/admin", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "保存に失敗しました" });
      return;
    }
    setMsg({ type: "ok", text: okText });
    await load();
  };

  const handleTestEmail = async () => {
    setMsg(null);
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "test_email", to: testEmailTo }),
    });
    const d = await res.json();
    if (!res.ok || !d.sent) {
      setMsg({ type: "err", text: d.error || "テスト送信に失敗しました" });
      return;
    }
    setMsg({
      type: "ok",
      text: `テスト通知を実行しました（送信方式: ${d.mode === "resend" ? "Resend" : "ローカルログ出力"}）`,
    });
  };

  const handleRestoreJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!confirm("バックアップJSONからデータを復元しますか？現在のデータは上書きされます。")) return;
    try {
      const text = await file.text();
      const backup = JSON.parse(text);
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore_backup", backup }),
      });
      const d = await res.json();
      if (!res.ok) {
        setMsg({ type: "err", text: d.error || "復元に失敗しました" });
      } else {
        setMsg({ type: "ok", text: "バックアップを復元しました" });
        await load();
      }
    } catch {
      setMsg({ type: "err", text: "JSONファイルの読み込みに失敗しました" });
    }
  };

  const handleReopenYear = async (year: number) => {
    if (!confirm(`${year}年度の締めを解除しますか？（誤って締めた場合のみ使用してください）`)) return;
    const res = await fetch("/api/masters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reopen_fiscal_year", year }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "解除に失敗しました" });
    } else {
      setMsg({ type: "ok", text: `${year}年度の締めを解除しました` });
      await load();
    }
  };

  const filteredLogs = (data?.auditLogs ?? []).filter((l) => {
    if (selfOnly && !l.is_self_approval) return false;
    if (actionFilter && !l.action.toLowerCase().includes(actionFilter.toLowerCase()) && !l.actor_name.includes(actionFilter)) {
      return false;
    }
    return true;
  });

  return (
    <AppShell
      title="システム管理・操作履歴"
      subtitle="操作履歴（本人承認含む）・Excel書き出し・バックアップ/復元・メール通知・年度締め解除・メンテナンス・引き継ぎチェックリスト"
    >
      <div className="space-y-6">
        {msg && (
          <div
            className={`rounded-xl px-4 py-3 text-xs font-semibold ${
              msg.type === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"
            }`}
          >
            {msg.text}
          </div>
        )}

        {/* 管理者専用パネル */}
        {data?.isAdmin && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* バックアップ・Excel書き出し・復元 */}
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Database className="h-4 w-4 text-[#b84a45]" />
                データバックアップ・Excel書き出し・復元
              </h2>
              <p className="text-xs text-slate-500">
                接続モード: <strong className="text-slate-700">{data.storageMode === "supabase" ? "Supabase (PostgreSQL)" : "ローカルスタンドアロン (.data/)"}</strong>
              </p>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={exportYear}
                  onChange={(e) => setExportYear(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold"
                >
                  {data.fiscalYears.map((fy) => (
                    <option key={fy.year} value={fy.year}>{fy.year}年度</option>
                  ))}
                </select>
                <a
                  href={`/api/admin/backup?format=xlsx&fiscalYear=${exportYear}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 font-bold text-white hover:bg-emerald-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Excel書き出し (.xlsx)
                </a>
                <a
                  href="/api/admin/backup?format=json"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  JSONバックアップ
                </a>
              </div>

              {data.storageMode === "local" && (
                <div className="pt-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100">
                    <Upload className="h-3.5 w-3.5" />
                    JSONバックアップから復元
                    <input type="file" accept="application/json" onChange={handleRestoreJson} className="hidden" />
                  </label>
                </div>
              )}
            </section>

            {/* メール通知設定 */}
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs text-xs">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Mail className="h-4 w-4 text-[#b84a45]" />
                メール送信・通知の設定（Resend）
              </h2>
              <label className="flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={emailEnabled}
                  onChange={(e) => setEmailEnabled(e.target.checked)}
                />
                新規申請時に会計・会計補佐へメール通知する
              </label>
              <div>
                <label className="mb-1 block text-slate-600">送信元アドレス（独自ドメイン推奨）</label>
                <input
                  type="email"
                  value={mailFrom}
                  onChange={(e) => setMailFrom(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">
                <div className="font-bold text-slate-700">現在の通知先（会計・会計補佐）:</div>
                {data.approverEmails.map((a) => (
                  <div key={a.id}>
                    {a.name}（{a.role}）: {a.notification_email || "未登録"}
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() =>
                    saveSettings(
                      { email_notifications: { enabled: emailEnabled, from: mailFrom } },
                      "メール通知設定を保存しました"
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-[#ffc6c1] px-3.5 py-1.5 font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
                >
                  <Save className="h-3.5 w-3.5" />
                  通知設定を保存
                </button>
                <input
                  type="email"
                  value={testEmailTo}
                  onChange={(e) => setTestEmailTo(e.target.value)}
                  placeholder="テスト送信先メール"
                  className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
                <button
                  onClick={handleTestEmail}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold hover:bg-slate-50"
                >
                  テスト送信
                </button>
              </div>
            </section>

            {/* メンテナンスモード & 年度締め解除 */}
            <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs text-xs">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                メンテナンスモード・年度締めの解除
              </h2>
              <div className="space-y-2 rounded-xl border border-slate-200 p-3">
                <label className="flex items-center gap-2 font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={maintEnabled}
                    onChange={(e) => setMaintEnabled(e.target.checked)}
                  />
                  メンテナンスモードを有効にする（管理者以外は操作停止）
                </label>
                <input
                  type="text"
                  value={maintMessage}
                  onChange={(e) => setMaintMessage(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
                <button
                  onClick={() =>
                    saveSettings(
                      { maintenance_mode: { enabled: maintEnabled, message: maintMessage } },
                      `メンテナンスモードを${maintEnabled ? "有効" : "無効"}にしました`
                    )
                  }
                  className="rounded-lg bg-amber-600 px-3.5 py-1.5 font-bold text-white hover:bg-amber-700"
                >
                  メンテナンス設定を反映
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="font-bold text-slate-700">締め済み年度の解除（誤って締めた場合）</div>
                {data.fiscalYears.filter((f) => f.status === "closed").length === 0 ? (
                  <p className="text-slate-400">締め済みの年度はありません</p>
                ) : (
                  data.fiscalYears
                    .filter((f) => f.status === "closed")
                    .map((fy) => (
                      <div key={fy.year} className="flex items-center justify-between rounded bg-slate-50 px-3 py-2">
                        <span className="font-bold">{fy.year}年度（締め済み）</span>
                        <button
                          onClick={() => handleReopenYear(fy.year)}
                          className="inline-flex items-center gap-1 rounded bg-rose-600 px-3 py-1 font-bold text-white"
                        >
                          <RotateCcw className="h-3 w-3" />
                          締めを解除
                        </button>
                      </div>
                    ))
                )}
              </div>
            </section>

            {/* 11.3 年度初めの担当交代チェックリスト */}
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs text-xs">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ClipboardCheck className="h-4 w-4 text-emerald-700" />
                年度初めの担当交代チェックリスト（第11.3章）
              </h2>
              <div className="space-y-2">
                {HANDOVER_CHECKLIST_ITEMS.map((item) => (
                  <label
                    key={item.id}
                    className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 hover:bg-slate-100/70"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(checklist[item.id])}
                      onChange={(e) => {
                        const next = { ...checklist, [item.id]: e.target.checked };
                        setChecklist(next);
                        saveSettings({ handover_checklist: next }, "チェックリストを更新しました");
                      }}
                      className="mt-0.5 accent-emerald-700"
                    />
                    <div>
                      <div className="font-bold text-slate-800">
                        {item.step}. {item.title}
                      </div>
                      <div className="text-[11px] text-slate-500">{item.detail}</div>
                    </div>
                  </label>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* 操作履歴一覧 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">操作履歴（監査ログ）</h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="text"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                placeholder="操作者・操作種別で検索..."
                className="rounded-lg border border-slate-300 px-3 py-1"
              />
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1 font-semibold text-purple-800">
                <input
                  type="checkbox"
                  checked={selfOnly}
                  onChange={(e) => setSelfOnly(e.target.checked)}
                />
                本人承認のみ
              </label>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-3 py-2">日時</th>
                  <th className="px-3 py-2">操作者</th>
                  <th className="px-3 py-2">操作</th>
                  <th className="px-3 py-2">対象</th>
                  <th className="px-3 py-2">詳細（変更前後）</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 whitespace-nowrap text-slate-500">
                      {new Date(log.created_at).toLocaleString("ja-JP")}
                    </td>
                    <td className="px-3 py-2 font-semibold">
                      {log.actor_name}
                      {log.is_self_approval && (
                        <span className="ml-1.5 rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800">
                          本人承認
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">{log.action}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {log.target_type}
                      {log.target_id ? `:${log.target_id.slice(0, 8)}` : ""}
                    </td>
                    <td className="px-3 py-2 font-mono text-[10px] text-slate-500 max-w-md truncate">
                      {log.before_data ? `前: ${JSON.stringify(log.before_data)} → ` : ""}
                      {log.after_data ? `後: ${JSON.stringify(log.after_data)}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
