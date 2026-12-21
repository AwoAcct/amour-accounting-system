"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, Music, ShieldCheck } from "lucide-react";
import { useAuth } from "@/components/AuthContext";

const DEMO_ACCOUNTS = [
  { id: "kaikei01", label: "会計アカウント", role: "会計 + 管理者", desc: "全権限・権限設定・システム管理" },
];

export default function LoginPage() {
  const { refresh, storageMode, appEnv } = useAuth();
  const router = useRouter();

  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [requireTotp, setRequireTotp] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          login_id: loginId,
          password,
          totp_code: requireTotp ? totpCode : undefined,
        }),
      });
      const data = await res.json();
      if (data.requireTotp) {
        setRequireTotp(true);
        setError(data.error || "二要素認証コードを入力してください");
        setSubmitting(false);
        return;
      }
      if (!res.ok) {
        setError(data.error || "ログインに失敗しました");
        setSubmitting(false);
        return;
      }
      await refresh();
      router.replace("/");
    } catch {
      setError("通信エラーが発生しました");
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-[#ffe8e5] via-[#ffc6c1] to-[#f4aba4] px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-[#f2ada6]/60 bg-white p-7 shadow-xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#ffc6c1] text-[#4a1d1f] shadow-xs">
            <Music className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-[#4a1d1f]">Amour Wind Orchestra</h1>
          <p className="mt-1 text-xs text-slate-500">会計Webシステム ログイン</p>
          {appEnv === "staging" && (
            <span className="mt-2 rounded-full bg-amber-100 px-3 py-0.5 text-xs font-semibold text-amber-800">
              試験環境（2026年度検証用）
            </span>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">ログインID</label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="ログインIDを入力"
                autoComplete="username"
                required
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-[#b84a45] focus:outline-none focus:ring-2 focus:ring-[#ffc6c1]/60"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">パスワード</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="パスワードを入力"
                autoComplete="current-password"
                required
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-[#b84a45] focus:outline-none focus:ring-2 focus:ring-[#ffc6c1]/60"
              />
            </div>
          </div>

          {requireTotp && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-blue-900">
                <ShieldCheck className="h-4 w-4" />
                二要素認証コード（認証アプリの6桁）
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="000000"
                className="w-full rounded-lg border border-blue-300 bg-white px-3 py-2 text-center font-mono text-lg tracking-widest focus:border-blue-600 focus:outline-none"
              />
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-[#ffc6c1] py-2.5 text-sm font-bold text-[#4a1d1f] shadow-2xs transition hover:bg-[#f6afa8] disabled:opacity-60"
          >
            {submitting ? "ログイン中..." : "ログイン"}
          </button>
        </form>

        <p className="mt-4 text-center text-[11px] text-slate-500">
          パスワードを忘れた場合は、会計または会計補佐へ再発行をご依頼ください。
        </p>

        {storageMode === "local" && (
          <div className="mt-6 border-t border-slate-200 pt-4">
            <div className="mb-2 text-[11px] font-semibold text-slate-500">
              テスト用アカウント（共通パスワード: <code className="rounded bg-slate-100 px-1 py-0.5 text-slate-800">amour2027</code>）
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => {
                    setLoginId(acc.id);
                    setPassword("amour2027");
                    setError("");
                  }}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-2.5 py-1.5 text-left text-xs transition hover:border-[#f2ada6] hover:bg-[#fff9f8]"
                >
                  <div>
                    <span className="font-semibold text-slate-800">{acc.id}</span>
                    <span className="ml-1.5 text-slate-500">({acc.label})</span>
                    <div className="text-[10px] text-slate-400">{acc.desc}</div>
                  </div>
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                    {acc.role}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
