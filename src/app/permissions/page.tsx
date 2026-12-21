"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Lock, Save, Shield } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthContext";
import { OPERATIONS, ROLES } from "@/lib/constants";
import { isPermissionLocked } from "@/lib/domain/permissions";
import type { Operation, PublicMember, Role } from "@/lib/types";

export default function PermissionsPage() {
  const { refresh } = useAuth();
  const [matrix, setMatrix] = useState<Record<Role, Record<Operation, boolean>> | null>(null);
  const [members, setMembers] = useState<PublicMember[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/permissions");
    if (res.ok) {
      const d = await res.json();
      setMatrix(d.matrix);
      setMembers(d.members ?? []);
    } else {
      const d = await res.json();
      setMsg({ type: "err", text: d.error || "権限設定を読み込めませんでした" });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleCell = (role: Role, op: Operation) => {
    if (!matrix) return;
    if (isPermissionLocked(role, op).locked) return;
    setMatrix({
      ...matrix,
      [role]: {
        ...matrix[role],
        [op]: !matrix[role][op],
      },
    });
  };

  const handleSaveMatrix = async () => {
    if (!matrix) return;
    setSaving(true);
    setMsg(null);
    const updates: Array<{ role: Role; operation: Operation; allowed: boolean }> = [];
    for (const role of ROLES) {
      for (const op of OPERATIONS) {
        updates.push({ role, operation: op.key, allowed: matrix[role][op.key] });
      }
    }
    const res = await fetch("/api/permissions", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ updates }),
    });
    const d = await res.json();
    setSaving(false);
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "保存に失敗しました" });
      return;
    }
    setMsg({ type: "ok", text: "権限設定を保存しました（UI・API・DB側RLSへ即時反映され、操作履歴に記録されます）" });
    await refresh();
  };

  const toggleAdmin = async (member: PublicMember) => {
    setMsg(null);
    const res = await fetch("/api/permissions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ member_id: member.id, is_admin: !member.is_admin }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "管理者ステータスの変更に失敗しました" });
      return;
    }
    setMsg({
      type: "ok",
      text: `${member.name} さんの管理者ステータスを${!member.is_admin ? "付与" : "解除"}しました`,
    });
    await load();
    await refresh();
  };

  return (
    <AppShell
      title="権限設定・管理者ステータス（会計のみ）"
      subtitle="役職ごとの操作権限（○／×）と、システム保守用の「管理者」ステータスを設定します"
    >
      <div className="space-y-6">
        {msg && (
          <div
            className={`rounded-xl px-4 py-3 text-xs font-semibold ${
              msg.type === "ok" ? "border border-emerald-200 bg-emerald-50 text-emerald-800" : "border border-rose-200 bg-rose-50 text-rose-700"
            }`}
          >
            {msg.text}
          </div>
        )}

        {/* 役職×操作 権限マトリクス（4.2 / 4.3） */}
        {matrix && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">役職ごとの権限マトリクス</h2>
                <p className="text-[11px] text-slate-500">
                  「自分の申請」（全員○）、「権限設定」（会計のみ○）、および会計列のすべては固定で変更できません。
                </p>
              </div>
              <button
                disabled={saving}
                onClick={handleSaveMatrix}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#ffc6c1] px-4 py-2 text-xs font-bold text-[#4a1d1f] hover:bg-[#f6afa8] disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                権限設定を保存
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-xs">
                <thead>
                  <tr className="bg-[#ffc6c1] text-[#4a1d1f]">
                    <th className="px-3 py-2.5 text-left">操作</th>
                    {ROLES.map((role) => (
                      <th key={role} className="w-24 px-2 py-2.5 text-center">
                        {role}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {OPERATIONS.map((op) => (
                    <tr key={op.key} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-800">{op.label}</div>
                        <div className="text-[10px] text-slate-400">{op.description}</div>
                      </td>
                      {ROLES.map((role) => {
                        const lock = isPermissionLocked(role, op.key);
                        const allowed = matrix[role][op.key];
                        return (
                          <td key={role} className="px-2 py-2.5 text-center">
                            <button
                              type="button"
                              disabled={lock.locked}
                              onClick={() => toggleCell(role, op.key)}
                              title={lock.locked ? "固定項目（変更不可）" : "クリックで ○ / × を切替"}
                              className={`inline-flex h-8 w-12 items-center justify-center gap-0.5 rounded-lg font-bold transition ${
                                lock.locked
                                  ? allowed
                                    ? "cursor-not-allowed bg-slate-100 text-slate-500"
                                    : "cursor-not-allowed bg-slate-50 text-slate-300"
                                  : allowed
                                    ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                                    : "bg-rose-50 text-rose-500 hover:bg-rose-100"
                              }`}
                            >
                              <span>{allowed ? "○" : "×"}</span>
                              {lock.locked && <Lock className="h-2.5 w-2.5 opacity-60" />}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 管理者ステータスの付与・解除（4.4 / 4.5） */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-3">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <Shield className="h-4 w-4 text-amber-600" />
              「管理者」ステータスの付与・解除
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              管理者は「システム管理」画面（バックアップ・復元・通知設定・年度締め解除・メンテナンスモード）のみ操作でき、承認・団員変更・収支閲覧の権限は含まれません。管理者が0名になる解除はできません。
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            {members.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5"
              >
                <div>
                  <div className="font-bold text-slate-900">{m.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {m.role} ／ {m.part}
                  </div>
                </div>
                <button
                  onClick={() => toggleAdmin(m)}
                  className={`rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${
                    m.is_admin
                      ? "bg-amber-100 text-amber-900 hover:bg-amber-200"
                      : "border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {m.is_admin ? "管理者（解除）" : "付与する"}
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
