"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CalendarRange, Check, Copy, KeyRound, Pencil, Plus, RefreshCw, Trash2, UserCheck, UserPlus, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { MEMBER_CATEGORIES, PARTS, ROLES } from "@/lib/constants";
import {
  computeNextMonth,
  formatMonthShort,
  getDefaultFiscalYear,
  getFiscalYearMonths,
  getTodayIso,
} from "@/lib/domain/fiscal";
import type { MemberCategory, MemberPeriod, MemberPeriodStatus, PublicMember, Role } from "@/lib/types";

interface MemberWithPeriods extends PublicMember {
  periods: MemberPeriod[];
}

function getCurrentPeriod(periods: MemberPeriod[]): MemberPeriod | undefined {
  const currentYm = getTodayIso().slice(0, 7);
  const matching = periods.find(
    (p) => p.start_month <= currentYm && (!p.end_month || p.end_month >= currentYm)
  );
  return matching ?? periods[0];
}

export default function MembersPage() {
  const { fiscalYears } = useAuth();
  const [members, setMembers] = useState<MemberWithPeriods[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // One-time password display modal (Section 4.6)
  const [issuedCred, setIssuedCred] = useState<{ login_id: string; name: string; password: string } | null>(null);

  // Create member form
  const [showCreate, setShowCreate] = useState(false);
  const [cLoginId, setCLoginId] = useState("");
  const [cName, setCName] = useState("");
  const [cPart, setCPart] = useState(PARTS[0]);
  const [cRole, setCRole] = useState<Role>("一般");
  const [cCategory, setCCategory] = useState<MemberCategory>("社会人");
  const [cJoinDate, setCJoinDate] = useState(getTodayIso());
  const [cNotifEmail, setCNotifEmail] = useState("");
  const [cInitialPassword, setCInitialPassword] = useState("");
  const [cDuesExempt, setCDuesExempt] = useState(false);
  const [cEntranceExempt, setCEntranceExempt] = useState(false);

  // Edit member & periods drawer
  const [editing, setEditing] = useState<MemberWithPeriods | null>(null);
  const [eLoginId, setELoginId] = useState("");
  const [eName, setEName] = useState("");
  const [ePart, setEPart] = useState("");
  const [eRole, setERole] = useState<Role>("一般");
  const [eJoinDate, setEJoinDate] = useState("");
  const [eStatus, setEStatus] = useState<"active" | "resigned">("active");
  const [eLeaveDate, setELeaveDate] = useState("");
  const [eNotifEmail, setENotifEmail] = useState("");
  const [eDuesExempt, setEDuesExempt] = useState(false);
  const [eEntranceExempt, setEEntranceExempt] = useState(false);
  const [eExemptMonths, setEExemptMonths] = useState<string[]>([]);
  const [exemptPickerYear, setExemptPickerYear] = useState<number>(2026);

  // New period form inside edit panel
  const [pStartMonth, setPStartMonth] = useState("2026-04");
  const [pEndMonth, setPEndMonth] = useState("");
  const [pStatus, setPStatus] = useState<MemberPeriodStatus>("在団");
  const [pCategory, setPCategory] = useState<MemberCategory>("社会人");

  // Inline edit existing period
  const [editingPeriodId, setEditingPeriodId] = useState<string | null>(null);
  const [epStartMonth, setEpStartMonth] = useState("");
  const [epEndMonth, setEpEndMonth] = useState("");
  const [epStatus, setEpStatus] = useState<MemberPeriodStatus>("在団");
  const [epCategory, setEpCategory] = useState<MemberCategory>("社会人");

  // April Bulk Category Update (Section 6.3)
  const [showBulk, setShowBulk] = useState(false);
  const [bulkMonth, setBulkMonth] = useState("2026-04");
  const [bulkEdits, setBulkEdits] = useState<Record<string, { category: MemberCategory; status: MemberPeriodStatus }>>({});

  const load = useCallback(async (): Promise<MemberWithPeriods[]> => {
    const res = await fetch("/api/members");
    if (res.ok) {
      const d = await res.json();
      const list: MemberWithPeriods[] = d.members ?? [];
      setMembers(list);
      const map: Record<string, { category: MemberCategory; status: MemberPeriodStatus }> = {};
      for (const m of list.filter((x) => x.status === "active")) {
        const latest = getCurrentPeriod(m.periods);
        map[m.id] = {
          category: latest?.category ?? "社会人",
          status: latest?.status ?? "在団",
        };
      }
      setBulkEdits(map);
      return list;
    }
    return [];
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEditing(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const openEdit = (m: MemberWithPeriods) => {
    setEditing(m);
    setELoginId(m.login_id);
    setEName(m.name);
    setEPart(m.part);
    setERole(m.role);
    setEJoinDate(m.join_date);
    setEStatus(m.status);
    setELeaveDate(m.leave_date ?? "");
    setENotifEmail(m.notification_email ?? "");
    setEDuesExempt(Boolean(m.dues_exempt));
    setEEntranceExempt(Boolean(m.entrance_fee_exempt));
    setEExemptMonths(m.exempt_months ?? []);
    if (fiscalYears.length > 0) setExemptPickerYear(getDefaultFiscalYear(fiscalYears));
    const currentPeriod = getCurrentPeriod(m.periods);
    setPCategory(currentPeriod?.category ?? "社会人");
    setPStatus(currentPeriod?.status ?? "在団");
    setEditingPeriodId(null);
    setMsg(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        login_id: cLoginId,
        name: cName,
        part: cPart,
        role: cRole,
        category: cCategory,
        join_date: cJoinDate,
        notification_email: cNotifEmail || null,
        initial_password: cInitialPassword || null,
        dues_exempt: cDuesExempt,
        entrance_fee_exempt: cEntranceExempt,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "登録に失敗しました" });
      return;
    }
    setIssuedCred({ login_id: d.member.login_id, name: d.member.name, password: d.initialPassword });
    setShowCreate(false);
    setCLoginId("");
    setCName("");
    setCNotifEmail("");
    setCInitialPassword("");
    setCDuesExempt(false);
    setCEntranceExempt(false);
    await load();
  };

  const handleUpdateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setMsg(null);
    const res = await fetch(`/api/members/${editing.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        login_id: eLoginId,
        name: eName,
        part: ePart,
        role: eRole,
        join_date: eJoinDate,
        status: eStatus,
        leave_date: eStatus === "resigned" ? eLeaveDate || getTodayIso() : null,
        notification_email: eNotifEmail || null,
        dues_exempt: eDuesExempt,
        entrance_fee_exempt: eEntranceExempt,
        exempt_months: eExemptMonths,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "更新に失敗しました" });
      return;
    }
    setMsg({ type: "ok", text: `${eName} さんの情報を更新しました` });
    await load();
    setEditing(null);
  };

  const handleReissuePassword = async (m: MemberWithPeriods) => {
    const customPw = prompt(
      `${m.name}（${m.login_id}）の新しい初期パスワードを入力してください。\n空欄のままOKを押すと自動生成されます：`
    );
    if (customPw === null) return;
    const res = await fetch(`/api/members/${m.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reissue_password", new_password: customPw || null }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "再発行に失敗しました" });
      return;
    }
    setIssuedCred({ login_id: m.login_id, name: m.name, password: d.initialPassword });
  };

  const handleAddPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const res = await fetch(`/api/members/${editing.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "add_period",
        start_month: pStartMonth,
        end_month: pEndMonth || null,
        status: pStatus,
        category: pCategory,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "在籍期間の追加に失敗しました" });
      return;
    }
    setMsg({
      type: "ok",
      text: d.autoResumedPeriod
        ? `休団期間を追加し、翌月（${d.autoResumedPeriod.start_month}）からの在団期間を自動で作成しました`
        : "新しい在籍期間を追加しました（過去月の請求額は変更されません）",
    });
    setPEndMonth("");
    const updatedList = await load();
    const refreshed = updatedList.find((m) => m.id === editing.id) ?? null;
    setEditing(refreshed);
  };

  const startEditPeriod = (p: MemberPeriod) => {
    setEditingPeriodId(p.id);
    setEpStartMonth(p.start_month);
    setEpEndMonth(p.end_month ?? "");
    setEpStatus(p.status);
    setEpCategory(p.category);
    setMsg(null);
  };

  const handleUpdatePeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editingPeriodId) return;
    setMsg(null);
    const res = await fetch(`/api/members/${editing.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_period",
        period_id: editingPeriodId,
        start_month: epStartMonth,
        end_month: epEndMonth || null,
        status: epStatus,
        category: epCategory,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "在籍期間の変更に失敗しました" });
      return;
    }
    setEditingPeriodId(null);
    setMsg({
      type: "ok",
      text: d.autoResumedPeriod
        ? `在籍期間を変更し、翌月（${d.autoResumedPeriod.start_month}）からの在団期間を自動で作成しました`
        : "在籍期間・区分を変更しました",
    });
    const updatedList = await load();
    const refreshed = updatedList.find((m) => m.id === editing.id) ?? null;
    setEditing(refreshed);
  };

  const handleDeletePeriod = async (period: MemberPeriod) => {
    if (!editing) return;
    if (
      !confirm(
        `在籍期間「${period.start_month} 〜 ${period.end_month ?? "現在"}（${period.status}・${period.category}）」を削除しますか？`
      )
    ) {
      return;
    }
    setMsg(null);
    const res = await fetch(`/api/members/${editing.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_period", period_id: period.id }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "在籍期間の削除に失敗しました" });
      return;
    }
    setMsg({ type: "ok", text: "在籍期間を削除しました" });
    const updatedList = await load();
    const refreshed = updatedList.find((m) => m.id === editing.id) ?? null;
    setEditing(refreshed);
  };

  const handleBulkSave = async () => {
    const updates = Object.entries(bulkEdits).map(([member_id, v]) => ({
      member_id,
      category: v.category,
      status: v.status,
    }));
    const res = await fetch("/api/members/bulk-categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ effective_month: bulkMonth, updates }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "一括更新に失敗しました" });
      return;
    }
    setShowBulk(false);
    setMsg({ type: "ok", text: `${bulkMonth} 適用で ${d.count} 名の区分を一括更新しました` });
    await load();
  };

  return (
    <AppShell
      title="団員・アカウント管理"
      subtitle="団員登録・ID/初期パスワード発行・再発行・在籍期間（区分変更・休団・退団）・4月一括区分更新"
    >
      <div className="space-y-4">
        {/* アクションバー */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-600">
            在籍中: <strong>{members.filter((m) => m.status === "active").length} 名</strong> ／ 退団済:{" "}
            {members.filter((m) => m.status === "resigned").length} 名
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setShowBulk((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <CalendarRange className="h-4 w-4" />
              年度初め（4月）区分一括更新
            </button>
            <button
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#ffc6c1] px-4 py-2 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
            >
              <UserPlus className="h-4 w-4" />
              新規団員登録・アカウント発行
            </button>
          </div>
        </div>

        {/* 初期パスワード一度だけ表示モーダル（4.6） */}
        {issuedCred && (
          <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-5 shadow-md">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
                  <KeyRound className="h-4 w-4" />
                  初期パスワードを発行しました（この画面に一度だけ表示されます）
                </div>
                <p className="mt-1 text-xs text-amber-900">
                  必ず控えて、他の人に見られない方法（個別の連絡など）で本人へお伝えください。
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-4 rounded-xl bg-white px-4 py-3 font-mono text-sm">
                  <span>氏名: <strong>{issuedCred.name}</strong></span>
                  <span>ログインID: <strong>{issuedCred.login_id}</strong></span>
                  <span>初期パスワード: <strong className="text-rose-700">{issuedCred.password}</strong></span>
                  <button
                    onClick={() => navigator.clipboard?.writeText(`ログインID: ${issuedCred.login_id}\n初期パスワード: ${issuedCred.password}`)}
                    className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-1 font-sans text-xs font-semibold hover:bg-slate-200"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    コピー
                  </button>
                </div>
              </div>
              <button
                onClick={() => setIssuedCred(null)}
                className="rounded-lg border border-amber-300 px-3 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100"
              >
                閉じる
              </button>
            </div>
          </div>
        )}

        {msg && (
          <div
            className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${
              msg.type === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"
            }`}
          >
            {msg.text}
          </div>
        )}

        {/* 新規団員登録フォーム */}
        {showCreate && (
          <form onSubmit={handleCreate} className="space-y-4 rounded-2xl border border-[#f2ada6] bg-white p-5">
            <div className="text-sm font-bold text-[#4a1d1f]">団員登録・アカウント発行</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">ログインID（半角英数字・重複不可）</label>
                <input
                  type="text"
                  value={cLoginId}
                  onChange={(e) => setCLoginId(e.target.value)}
                  placeholder="例: yamada02"
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">氏名</label>
                <input
                  type="text"
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">パート</label>
                <select
                  value={cPart}
                  onChange={(e) => setCPart(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  {PARTS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">区分（6種）</label>
                <select
                  value={cCategory}
                  onChange={(e) => setCCategory(e.target.value as MemberCategory)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  {MEMBER_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">役職</label>
                <select
                  value={cRole}
                  onChange={(e) => setCRole(e.target.value as Role)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">入団日</label>
                <input
                  type="date"
                  value={cJoinDate}
                  onChange={(e) => setCJoinDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div className="sm:col-span-2 xl:col-span-3">
                <label className="mb-1 block text-xs font-semibold">
                  初期パスワード（任意／空欄の場合は自動生成）
                </label>
                <input
                  type="text"
                  value={cInitialPassword}
                  onChange={(e) => setCInitialPassword(e.target.value)}
                  placeholder="任意で指定する場合のみ入力（空欄なら安全なパスワードを自動生成）"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm"
                />
              </div>
              <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-400 bg-slate-200/80 px-3 py-2 text-xs font-semibold text-slate-900">
                  <input
                    type="checkbox"
                    checked={cDuesExempt}
                    onChange={(e) => setCDuesExempt(e.target.checked)}
                    className="h-4 w-4 accent-slate-700"
                  />
                  全期間の団費免除（全月団費・入団費を免除）
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={cEntranceExempt || cDuesExempt}
                    disabled={cDuesExempt}
                    onChange={(e) => setCEntranceExempt(e.target.checked)}
                    className="h-4 w-4 accent-slate-700"
                  />
                  入団費免除（入団費のみ免除）
                </label>
              </div>
              {(cRole === "会計" || cRole === "会計補佐") && (
                <div className="sm:col-span-2 xl:col-span-3">
                  <label className="mb-1 block text-xs font-semibold">
                    通知先メールアドレス（会計・会計補佐のみ・新規申請通知用）
                  </label>
                  <input
                    type="email"
                    value={cNotifEmail}
                    onChange={(e) => setCNotifEmail(e.target.value)}
                    placeholder="example@domain.com"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg border border-slate-300 px-4 py-1.5 text-xs">
                キャンセル
              </button>
              <button type="submit" className="rounded-lg bg-[#ffc6c1] px-5 py-1.5 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]">
                登録して初期パスワードを発行
              </button>
            </div>
          </form>
        )}

        {/* 4月一括区分更新 */}
        {showBulk && (
          <div className="space-y-3 rounded-2xl border border-indigo-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-indigo-950">
                年度初めの区分一括更新（進学・楽器借用の開始/終了をまとめて反映）
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span>適用開始月:</span>
                <input
                  type="month"
                  value={bulkMonth}
                  onChange={(e) => setBulkMonth(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1 font-semibold"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {members
                .filter((m) => m.status === "active")
                .map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5 text-xs">
                    <div>
                      <div className="font-bold">{m.name}</div>
                      <div className="text-[10px] text-slate-500">{m.part}</div>
                    </div>
                    <select
                      value={bulkEdits[m.id]?.category ?? "社会人"}
                      onChange={(e) =>
                        setBulkEdits((prev) => ({
                          ...prev,
                          [m.id]: {
                            ...(prev[m.id] ?? { status: "在団" }),
                            category: e.target.value as MemberCategory,
                          },
                        }))
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      {MEMBER_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                ))}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowBulk(false)} className="rounded-lg border border-slate-300 px-4 py-1.5 text-xs">
                閉じる
              </button>
              <button onClick={handleBulkSave} className="rounded-lg bg-indigo-700 px-5 py-1.5 text-xs font-bold text-white">
                一括更新を実行
              </button>
            </div>
          </div>
        )}

        {/* 編集・在籍期間管理モーダル（画面サイズ問わずその場で即表示） */}
        {editing && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditing(null);
            }}
          >
            <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-t-2xl border border-[#f2ada6] bg-white shadow-2xl sm:rounded-2xl">
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#f2ada6] bg-[#ffc6c1] px-5 py-3.5 text-[#4a1d1f]">
                <div>
                  <div className="text-sm font-bold">
                    {editing.name}（{editing.login_id}）の編集・在籍期間管理
                  </div>
                  <div className="text-[11px] text-[#7c3b3d]">
                    {editing.part} ／ {editing.role}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2.5 py-1 text-xs font-bold text-[#4a1d1f] hover:bg-white"
                >
                  <X className="h-4 w-4" />
                  閉じる
                </button>
              </div>

              {msg && (
                <div className="px-5 pt-4">
                  <div
                    className={`rounded-xl px-4 py-2.5 text-xs font-semibold ${
                      msg.type === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-5 p-5 lg:grid-cols-2">
                <form onSubmit={handleUpdateMember} className="space-y-3">
                  <div className="text-sm font-bold text-[#4a1d1f]">
                    基本情報・役職・退団の編集
                  </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="col-span-2">
                  <label className="mb-1 block font-semibold">
                    ログインID（半角英数字・ハイフン・アンダースコア／変更しても履歴・パスワードは維持されます）
                  </label>
                  <input
                    type="text"
                    value={eLoginId}
                    onChange={(e) => setELoginId(e.target.value)}
                    required
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">氏名</label>
                  <input value={eName} onChange={(e) => setEName(e.target.value)} className="w-full rounded border border-slate-300 px-2.5 py-1.5" />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">パート</label>
                  <select value={ePart} onChange={(e) => setEPart(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5">
                    {PARTS.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">役職</label>
                  <select value={eRole} onChange={(e) => setERole(e.target.value as Role)} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5">
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">アカウント状態</label>
                  <select value={eStatus} onChange={(e) => setEStatus(e.target.value as "active" | "resigned")} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5">
                    <option value="active">在籍（ログイン可）</option>
                    <option value="resigned">退団（ログイン停止・記録保持）</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block font-semibold">入団日</label>
                  <input type="date" value={eJoinDate} onChange={(e) => setEJoinDate(e.target.value)} required className="w-full rounded border border-slate-300 px-2.5 py-1.5" />
                </div>
                {eStatus === "resigned" && (
                  <div className="col-span-2">
                    <label className="mb-1 block font-semibold">退団日（その月まで団費発生）</label>
                    <input type="date" value={eLeaveDate} onChange={(e) => setELeaveDate(e.target.value)} className="w-full rounded border border-slate-300 px-2.5 py-1.5" />
                  </div>
                )}
                <div className="col-span-2 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-400 bg-slate-200/80 px-3 py-2 text-xs font-semibold text-slate-900">
                      <input
                        type="checkbox"
                        checked={eDuesExempt}
                        onChange={(e) => setEDuesExempt(e.target.checked)}
                        className="h-4 w-4 accent-slate-700"
                      />
                      全期間の団費免除（全月団費・入団費を免除）
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={eEntranceExempt || eDuesExempt}
                        disabled={eDuesExempt}
                        onChange={(e) => setEEntranceExempt(e.target.checked)}
                        className="h-4 w-4 accent-slate-700"
                      />
                      入団費免除（入団費のみ免除）
                    </label>
                  </div>

                  {/* 月単位の団費免除 */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700">
                        月単位の団費免除（対象月をクリックで切替）
                      </span>
                      <select
                        value={exemptPickerYear}
                        onChange={(e) => setExemptPickerYear(Number(e.target.value))}
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold"
                      >
                        {(fiscalYears.length > 0 ? fiscalYears : [{ year: 2026 }]).map((fy) => (
                          <option key={fy.year} value={fy.year}>
                            {fy.year}年度
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-4 xl:grid-cols-6">
                      {getFiscalYearMonths(exemptPickerYear).map((ym) => {
                        const active = eExemptMonths.includes(ym);
                        return (
                          <button
                            key={ym}
                            type="button"
                            disabled={eDuesExempt}
                            onClick={() =>
                              setEExemptMonths((prev) =>
                                prev.includes(ym) ? prev.filter((x) => x !== ym) : [...prev, ym].sort()
                              )
                            }
                            className={`whitespace-nowrap rounded-md border px-1.5 py-1 text-center text-[11px] font-semibold transition ${
                              eDuesExempt
                                ? "cursor-not-allowed border-slate-300 bg-slate-200 text-slate-600"
                                : active
                                  ? "border-slate-700 bg-slate-600 text-white"
                                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-500"
                            }`}
                          >
                            {formatMonthShort(ym)}
                            {active && !eDuesExempt ? " 免" : ""}
                          </button>
                        );
                      })}
                    </div>
                    {eExemptMonths.length > 0 && !eDuesExempt && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-700">
                        <span>選択中の免除月: {eExemptMonths.join(", ")}</span>
                        <button
                          type="button"
                          onClick={() => setEExemptMonths([])}
                          className="underline hover:text-rose-600"
                        >
                          すべて解除
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                {(eRole === "会計" || eRole === "会計補佐") && (
                  <div className="col-span-2">
                    <label className="mb-1 block font-semibold">通知先メールアドレス</label>
                    <input type="email" value={eNotifEmail} onChange={(e) => setENotifEmail(e.target.value)} className="w-full rounded border border-slate-300 px-2.5 py-1.5" />
                  </div>
                )}
              </div>
              <div className="flex gap-2">
                <button type="submit" className="rounded-lg bg-[#ffc6c1] px-4 py-1.5 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]">
                  基本情報を保存
                </button>
                <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs">
                  閉じる
                </button>
              </div>
            </form>

            <div className="space-y-3 border-t border-slate-100 pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
              <div className="text-sm font-bold text-[#4a1d1f]">在籍期間の履歴・区分変更／休団登録</div>
              <div className="space-y-1.5 text-xs">
                {editing.periods.map((p) =>
                  editingPeriodId === p.id ? (
                    <form
                      key={p.id}
                      onSubmit={handleUpdatePeriod}
                      className="space-y-2 rounded-xl border border-[#f2ada6] bg-[#fff9f8] p-3"
                    >
                      <div className="font-bold text-[#4a1d1f]">この期間・区分を変更</div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px]">開始月</label>
                          <input
                            type="month"
                            value={epStartMonth}
                            onChange={(e) => setEpStartMonth(e.target.value)}
                            required
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px]">終了月（任意）</label>
                          <input
                            type="month"
                            value={epEndMonth}
                            onChange={(e) => setEpEndMonth(e.target.value)}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px]">状態</label>
                          <select
                            value={epStatus}
                            onChange={(e) => setEpStatus(e.target.value as MemberPeriodStatus)}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                          >
                            <option value="在団">在団</option>
                            <option value="休団">休団（一律 休団費）</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px]">区分</label>
                          <select
                            value={epCategory}
                            onChange={(e) => setEpCategory(e.target.value as MemberCategory)}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                          >
                            {MEMBER_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 rounded-lg bg-[#ffc6c1] px-3 py-1 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          変更を保存
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPeriodId(null)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
                        >
                          キャンセル
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 px-3 py-1.5">
                      <span className="whitespace-nowrap font-mono">{p.start_month} 〜 {p.end_month ?? "現在"}</span>
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span>
                          <span className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${p.status === "休団" ? "bg-purple-100 text-purple-800" : "bg-emerald-100 text-emerald-800"}`}>
                            {p.status}
                          </span>
                          {p.category}
                        </span>
                        <button
                          type="button"
                          onClick={() => startEditPeriod(p)}
                          title="この期間の区分・状態・年月を変更"
                          className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200/70"
                        >
                          <Pencil className="h-3 w-3" />
                          変更
                        </button>
                        <button
                          type="button"
                          disabled={editing.periods.length <= 1}
                          onClick={() => handleDeletePeriod(p)}
                          title={
                            editing.periods.length <= 1
                              ? "最低1つの期間が必要です（先に正しい期間を追加してから削除してください）"
                              : "この期間を削除"
                          }
                          className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          削除
                        </button>
                      </div>
                    </div>
                  )
                )}
              </div>
              <form onSubmit={handleAddPeriod} className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
                <div className="font-bold text-slate-700">新しい期間を追加（前期間は自動で前月締め）</div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px]">開始月</label>
                    <input type="month" value={pStartMonth} onChange={(e) => setPStartMonth(e.target.value)} required className="w-full rounded border border-slate-300 bg-white px-2 py-1" />
                  </div>
                  <div>
                    <label className="block text-[11px]">終了月（任意）</label>
                    <input type="month" value={pEndMonth} onChange={(e) => setPEndMonth(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2 py-1" />
                  </div>
                  <div>
                    <label className="block text-[11px]">状態</label>
                    <select value={pStatus} onChange={(e) => setPStatus(e.target.value as MemberPeriodStatus)} className="w-full rounded border border-slate-300 bg-white px-2 py-1">
                      <option value="在団">在団</option>
                      <option value="休団">休団（一律 休団費）</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px]">区分</label>
                    <select value={pCategory} onChange={(e) => setPCategory(e.target.value as MemberCategory)} className="w-full rounded border border-slate-300 bg-white px-2 py-1">
                      {MEMBER_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                </div>
                {pStatus === "休団" && (
                  <p className="rounded bg-purple-50 px-2.5 py-1.5 text-[11px] text-purple-800">
                    {pEndMonth && /^\d{4}-\d{2}$/.test(pEndMonth)
                      ? `終了月の翌月（${computeNextMonth(pEndMonth)}）から、自動で「在団（${pCategory}）」期間が作成されます。`
                      : "終了月を指定すると、終了月の翌月から自動で「在団」期間が作成されます。"}
                  </p>
                )}
                <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white">
                  <Plus className="h-3.5 w-3.5" />
                  期間を追加
                </button>
              </form>
            </div>
              </div>
            </div>
          </div>
        )}

        {/* モバイル・狭いウィンドウ用 団員カード一覧 */}
        <div className="space-y-2 md:hidden">
          {members.map((m, idx) => {
            const latest = getCurrentPeriod(m.periods);
            const isPartStart = idx > 0 && members[idx - 1].part !== m.part;
            return (
              <React.Fragment key={m.id}>
                {isPartStart && (
                  <div className="mt-3 flex items-center gap-2 pt-2">
                    <div className="h-[2px] flex-1 bg-[#d98c84]" />
                    <span className="text-[10px] font-bold text-[#7c3b3d]">{m.part}</span>
                    <div className="h-[2px] flex-1 bg-[#d98c84]" />
                  </div>
                )}
                <div
                  className={`rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs ${
                    m.status === "resigned" ? "opacity-60" : ""
                  }`}
                >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-900">{m.name}</span>
                      <span className="rounded bg-[#fff0ee] px-2 py-0.5 text-[10px] font-semibold text-[#4a1d1f]">
                        {m.role}
                      </span>
                      {m.is_admin && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          管理者
                        </span>
                      )}
                      {m.dues_exempt && (
                        <span className="rounded bg-slate-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          団費免除
                        </span>
                      )}
                      {!m.dues_exempt && m.entrance_fee_exempt && (
                        <span className="rounded bg-slate-300 px-1.5 py-0.5 text-[10px] font-semibold text-slate-900">
                          入団費免除
                        </span>
                      )}
                      {!m.dues_exempt && (m.exempt_months?.length ?? 0) > 0 && (
                        <span className="rounded bg-slate-300 px-1.5 py-0.5 text-[10px] font-semibold text-slate-900">
                          月別免除({m.exempt_months!.length}ヶ月)
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      <span className="font-mono">{m.login_id}</span> ・ {m.part} ・{" "}
                      {m.status === "resigned" ? `退団 (${m.leave_date})` : latest?.category ?? "-"}
                      {latest?.status === "休団" ? "（休団中）" : ""}
                    </div>
                  </div>
                </div>
                <div className="mt-2.5 flex gap-2">
                  <button
                    onClick={() => openEdit(m)}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#ffc6c1] px-3 py-1.5 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8]"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    ステータス・期間を変更
                  </button>
                  <button
                    onClick={() => handleReissuePassword(m)}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    PW再発行
                  </button>
                </div>
                </div>
              </React.Fragment>
            );
          })}
        </div>

        {/* タブレット・デスクトップ用 団員一覧テーブル */}
        <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-2xs md:block">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="hidden whitespace-nowrap px-3 py-2.5 xl:table-cell xl:px-4">ログインID</th>
                <th className="whitespace-nowrap px-3 py-2.5 xl:px-4">氏名</th>
                <th className="whitespace-nowrap px-3 py-2.5 xl:px-4">パート</th>
                <th className="whitespace-nowrap px-3 py-2.5 xl:px-4">現在の区分 / 状態</th>
                <th className="whitespace-nowrap px-3 py-2.5 xl:px-4">役職 / 管理者</th>
                <th className="hidden whitespace-nowrap px-3 py-2.5 xl:table-cell xl:px-4">入団日</th>
                <th className="hidden whitespace-nowrap px-3 py-2.5 2xl:table-cell 2xl:px-4">通知先メール</th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right xl:px-4">操作</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m, idx) => {
                const latest = getCurrentPeriod(m.periods);
                const isPartEnd = idx < members.length - 1 && members[idx + 1].part !== m.part;
                return (
                  <tr
                    key={m.id}
                    className={`${isPartEnd ? "border-b-2 border-[#d98c84]" : "border-b border-slate-100"} ${
                      m.status === "resigned" ? "bg-slate-50 text-slate-400" : "hover:bg-slate-50"
                    }`}
                  >
                    <td className="hidden whitespace-nowrap px-3 py-2.5 font-mono font-semibold xl:table-cell xl:px-4 xl:py-3">
                      {m.login_id}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 xl:px-4 xl:py-3">
                      <div className="font-bold text-slate-900">{m.name}</div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-500 xl:hidden">
                        {m.login_id}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 xl:px-4 xl:py-3">{m.part}</td>
                    <td className="px-3 py-2.5 xl:px-4 xl:py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        {m.status === "resigned" ? (
                          <span className="whitespace-nowrap rounded bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                            退団 ({m.leave_date})
                          </span>
                        ) : (
                          <>
                            <span className="whitespace-nowrap rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                              {latest?.category ?? "-"}
                            </span>
                            {latest?.status === "休団" && (
                              <span className="whitespace-nowrap rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold text-purple-800">
                                休団中
                              </span>
                            )}
                            {m.dues_exempt && (
                              <span className="whitespace-nowrap rounded bg-slate-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                団費免除
                              </span>
                            )}
                            {!m.dues_exempt && m.entrance_fee_exempt && (
                              <span className="whitespace-nowrap rounded bg-slate-300 px-1.5 py-0.5 text-[10px] font-semibold text-slate-900">
                                入団費免除
                              </span>
                            )}
                            {!m.dues_exempt && (m.exempt_months?.length ?? 0) > 0 && (
                              <span className="whitespace-nowrap rounded bg-slate-300 px-1.5 py-0.5 text-[10px] font-semibold text-slate-900">
                                免除月({m.exempt_months!.length})
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 xl:px-4 xl:py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="whitespace-nowrap rounded bg-[#fff0ee] px-2 py-0.5 font-semibold text-[#4a1d1f]">
                          {m.role}
                        </span>
                        {m.is_admin && (
                          <span className="whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            管理者
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="hidden whitespace-nowrap px-3 py-2.5 xl:table-cell xl:px-4 xl:py-3">
                      {m.join_date}
                    </td>
                    <td className="hidden whitespace-nowrap px-3 py-2.5 text-slate-500 2xl:table-cell 2xl:px-4 2xl:py-3">
                      {m.notification_email ?? "-"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right xl:px-4 xl:py-3">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => openEdit(m)}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <UserCheck className="h-3 w-3 shrink-0" />
                          編集・期間
                        </button>
                        <button
                          onClick={() => handleReissuePassword(m)}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          <RefreshCw className="h-3 w-3 shrink-0" />
                          PW再発行
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
