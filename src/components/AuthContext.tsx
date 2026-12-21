"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { FiscalYear, Fund, SessionUser } from "@/lib/types";

interface AuthState {
  loading: boolean;
  authenticated: boolean;
  session: SessionUser | null;
  maintenance: { enabled: boolean; message: string };
  appEnv: string;
  storageMode: "supabase" | "local";
  counts: { pendingRequests: number; unrefunded: number };
  fiscalYears: FiscalYear[];
  funds: Fund[];
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [session, setSession] = useState<SessionUser | null>(null);
  const [maintenance, setMaintenance] = useState({ enabled: false, message: "" });
  const [appEnv, setAppEnv] = useState("development");
  const [storageMode, setStorageMode] = useState<"supabase" | "local">("local");
  const [counts, setCounts] = useState({ pendingRequests: 0, unrefunded: 0 });
  const [fiscalYears, setFiscalYears] = useState<FiscalYear[]>([]);
  const [funds, setFunds] = useState<Fund[]>([]);
  const pathname = usePathname();
  const router = useRouter();

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = await res.json();
      setMaintenance(data.maintenance ?? { enabled: false, message: "" });
      setAppEnv(data.appEnv ?? "development");
      if (data.authenticated && data.session) {
        setAuthenticated(true);
        setSession(data.session);
        setStorageMode(data.session.storageMode ?? "local");
        setCounts(data.counts ?? { pendingRequests: 0, unrefunded: 0 });
        setFiscalYears(data.fiscalYears ?? []);
        setFunds(data.funds ?? []);
      } else {
        setAuthenticated(false);
        setSession(null);
        setStorageMode(data.storageMode ?? "local");
      }
    } catch {
      setAuthenticated(false);
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!loading && !authenticated && pathname !== "/login") {
      router.replace("/login");
    }
  }, [loading, authenticated, pathname, router]);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthenticated(false);
    setSession(null);
    window.location.href = "/login";
  }, []);

  return (
    <AuthContext.Provider
      value={{
        loading,
        authenticated,
        session,
        maintenance,
        appEnv,
        storageMode,
        counts,
        fiscalYears,
        funds,
        refresh,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
