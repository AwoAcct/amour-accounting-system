"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  CheckSquare,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Home,
  LogOut,
  Menu,
  Music,
  Receipt,
  Settings,
  Shield,
  Sliders,
  User,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "./AuthContext";
import type { Operation } from "@/lib/types";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: Operation;
  anyPermissions?: Operation[];
  requireKaikei?: boolean;
  requireAdminOrAudit?: boolean;
  badgeKey?: "pendingRequests" | "unrefunded";
  group: "general" | "view" | "accounting" | "system";
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "ホーム", icon: Home, group: "general" },
  { href: "/requests/new", label: "申請フォーム", icon: FilePlus2, group: "general" },
  { href: "/mypage", label: "マイページ", icon: User, group: "general" },

  { href: "/financials", label: "収支表・比較", icon: BarChart3, permission: "view_financials", group: "view" },
  { href: "/dues", label: "団費集金名簿", icon: FileSpreadsheet, permission: "view_dues_matrix", group: "view" },
  {
    href: "/transactions",
    label: "取引一覧",
    icon: Receipt,
    anyPermissions: ["view_transactions", "manage_transactions"],
    group: "view",
  },

  {
    href: "/approvals",
    label: "承認待ち一覧",
    icon: CheckSquare,
    permission: "approve_requests",
    badgeKey: "pendingRequests",
    group: "accounting",
  },
  {
    href: "/refunds",
    label: "返金管理",
    icon: Wallet,
    permission: "manage_transactions",
    badgeKey: "unrefunded",
    group: "accounting",
  },
  { href: "/members", label: "団員・アカウント管理", icon: Users, permission: "manage_members", group: "accounting" },
  { href: "/masters", label: "マスタ・年度管理", icon: Sliders, permission: "manage_masters", group: "accounting" },
  { href: "/reports", label: "会計報告書（PDF・Excel）", icon: FileText, permission: "export_reports", group: "accounting" },

  { href: "/permissions", label: "権限設定", icon: Shield, requireKaikei: true, group: "system" },
  { href: "/admin", label: "システム管理", icon: Settings, requireAdminOrAudit: true, group: "system" },
];

export function AppShell({
  children,
  title,
  subtitle,
}: {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
}) {
  const { loading, authenticated, session, maintenance, appEnv, counts, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dismissPwPrompt, setDismissPwPrompt] = useState(false);

  useEffect(() => {
    if (!loading && !authenticated) {
      router.replace("/login");
    }
  }, [loading, authenticated, router]);

  if (loading || !authenticated || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fff9f8]">
        <div className="text-sm text-[#7c3b3d]">読み込み中...</div>
      </div>
    );
  }

  const { member, permissions } = session;

  const isVisible = (item: NavItem) => {
    if (item.requireKaikei) return member.role === "会計";
    if (item.requireAdminOrAudit) return member.is_admin || permissions.view_audit_logs;
    if (item.anyPermissions) return item.anyPermissions.some((p) => permissions[p]);
    if (item.permission) return permissions[item.permission];
    return true;
  };

  const visibleItems = NAV_ITEMS.filter(isVisible);
  const groups: Array<{ id: NavItem["group"]; label: string }> = [
    { id: "general", label: "団員メニュー" },
    { id: "view", label: "閲覧・集計" },
    { id: "accounting", label: "会計業務" },
    { id: "system", label: "権限・システム" },
  ];

  const renderNav = () => (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {groups.map((g) => {
        const items = visibleItems.filter((i) => i.group === g.id);
        if (items.length === 0) return null;
        return (
          <div key={g.id}>
            <div className="px-3 pb-1.5 text-[11px] font-bold tracking-wider text-[#7c3b3d]">
              {g.label}
            </div>
            <div className="space-y-0.5">
              {items.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                const badge = item.badgeKey ? counts[item.badgeKey] : 0;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold transition ${
                      active
                        ? "bg-white text-[#4a1d1f] shadow-xs"
                        : "text-[#4a1d1f]/85 hover:bg-white/50 hover:text-[#4a1d1f]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {badge > 0 && (
                      <span className="rounded-full bg-[#b84a45] px-2 py-0.5 text-[11px] font-bold text-white">
                        {badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-[#fff9f8]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#f2ada6] bg-[#ffc6c1] text-[#4a1d1f] lg:sticky lg:top-0 lg:flex lg:h-screen">
        <div className="flex items-center gap-2.5 border-b border-[#4a1d1f]/10 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/80 text-[#b84a45] shadow-2xs">
            <Music className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold leading-tight text-[#4a1d1f]">Amour 会計</div>
            <div className="text-[11px] text-[#7c3b3d]">Wind Orchestra</div>
          </div>
        </div>
        {renderNav()}
        <div className="border-t border-[#4a1d1f]/10 p-4">
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-[#4a1d1f]">{member.name}</div>
            <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
              <span className="rounded bg-white/70 px-1.5 py-0.5 font-semibold text-[#4a1d1f]">{member.role}</span>
              {member.is_admin && (
                <span className="rounded bg-[#b84a45] px-1.5 py-0.5 font-semibold text-white">管理者</span>
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-68 flex-col bg-[#ffc6c1] text-[#4a1d1f] shadow-xl">
            <div className="flex items-center justify-between border-b border-[#4a1d1f]/10 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <Music className="h-5 w-5 text-[#b84a45]" />
                <span className="text-sm font-bold">Amour 会計システム</span>
              </div>
              <button onClick={() => setMobileOpen(false)} className="rounded p-1 hover:bg-white/50">
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNav()}
            <div className="border-t border-[#4a1d1f]/10 p-4">
              <button
                onClick={logout}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-white/75 px-3 py-2 text-sm font-semibold text-[#4a1d1f] hover:bg-white"
              >
                <LogOut className="h-4 w-4" />
                ログアウト（{member.name}）
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Staging / Maintenance Banners */}
        {appEnv === "staging" && (
          <div className="bg-amber-500 px-4 py-1.5 text-center text-xs font-bold text-slate-950">
            【試験環境】2026年度データ検証用環境です（本番データには影響しません）
          </div>
        )}
        {maintenance.enabled && (
          <div className="flex items-center justify-center gap-2 bg-red-600 px-4 py-1.5 text-xs font-semibold text-white">
            <AlertTriangle className="h-4 w-4" />
            <span>メンテナンスモード有効中（管理者のみ操作可能）</span>
          </div>
        )}
        {member.must_change_password && !dismissPwPrompt && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
            <span>
              初期パスワードのままです。セキュリティのため
              <Link href="/mypage" className="mx-1 font-bold underline">
                マイページからパスワードを変更
              </Link>
              することをおすすめします。
            </span>
            <button
              onClick={() => setDismissPwPrompt(true)}
              className="rounded border border-amber-300 px-2 py-0.5 text-[11px] hover:bg-amber-100"
            >
              あとで変更する
            </button>
          </div>
        )}

        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-[#f2dcd9] bg-white/95 px-4 py-3 backdrop-blur lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="shrink-0 rounded-lg p-1.5 text-[#4a1d1f] hover:bg-[#fff0ee] lg:hidden"
              aria-label="メニューを開く"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              {title && <h1 className="truncate text-lg font-bold text-[#4a1d1f]">{title}</h1>}
              {subtitle && <p className="line-clamp-1 text-xs text-slate-500">{subtitle}</p>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-slate-600">
            <span className="hidden xl:inline">{member.part}</span>
            <span className="rounded-full bg-[#fff0ee] px-2.5 py-1 font-semibold text-[#4a1d1f]">
              {member.name}（{member.role}）
            </span>
            <button
              onClick={logout}
              title="ログアウト"
              aria-label="ログアウト"
              className="inline-flex items-center gap-1 rounded-lg border border-[#f2ada6] bg-white px-2.5 py-1 text-xs font-semibold text-[#4a1d1f] transition hover:bg-[#fff0ee]"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">ログアウト</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
