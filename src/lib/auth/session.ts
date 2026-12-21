import crypto from "crypto";
import { cookies } from "next/headers";
import { buildPermissionMapForRole } from "../domain/permissions";
import { isSupabaseConfigured } from "../db/supabase-client";
import { getDataStore } from "../db/repository";
import type { Member, Operation, PublicMember, SessionUser } from "../types";

export const SESSION_COOKIE_NAME = "amour_session";
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 7; // 7 days

function getSecret(): string {
  return process.env.APP_SESSION_SECRET || "amour-local-dev-secret-key-change-me";
}

interface SessionPayload {
  memberId: string;
  exp: number;
  mfaVerified: boolean;
}

export function signSessionToken(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac("sha256", getSecret()).update(body).digest("base64url");
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed.memberId || typeof parsed.exp !== "number") return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function stripSensitiveMember(m: Member): PublicMember {
  const { password_hash: _p, totp_secret: _t, ...rest } = m;
  return rest;
}

export async function setSessionCookie(memberId: string, mfaVerified = true): Promise<void> {
  const token = signSessionToken({
    memberId,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC,
    mfaVerified,
  });
  const isHttps =
    Boolean(process.env.VERCEL) ||
    (process.env.NEXT_PUBLIC_APP_URL || "").startsWith("https://");
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function getCurrentSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload || !payload.mfaVerified) return null;

  const store = getDataStore();
  const db = await store.getFullSnapshot();
  const member = db.members.find((m) => m.id === payload.memberId);
  if (!member || member.status !== "active") {
    return null;
  }

  const permissions = buildPermissionMapForRole(member.role, db.role_permissions);
  return {
    member: stripSensitiveMember(member),
    permissions,
    storageMode: isSupabaseConfigured() ? "supabase" : "local",
  };
}

export async function requireSession(options?: {
  permission?: Operation;
  requireAdmin?: boolean;
  requireKaikei?: boolean;
  allowDuringMaintenance?: boolean;
}): Promise<SessionUser> {
  const session = await getCurrentSession();
  if (!session) {
    throw new AuthError("ログインが必要です", 401);
  }

  const store = getDataStore();
  const db = await store.getFullSnapshot();
  if (
    !options?.allowDuringMaintenance &&
    db.system_settings.maintenance_mode.enabled &&
    !session.member.is_admin
  ) {
    throw new AuthError(db.system_settings.maintenance_mode.message || "現在メンテナンス中です", 503);
  }

  if (options?.requireKaikei && session.member.role !== "会計") {
    throw new AuthError("この操作は「会計」のみ実行できます", 403);
  }
  if (options?.requireAdmin && !session.member.is_admin) {
    throw new AuthError("この操作は「管理者」ステータスを持つ担当者のみ実行できます", 403);
  }
  if (options?.permission && !session.permissions[options.permission]) {
    throw new AuthError("この操作を行う権限がありません", 403);
  }

  return session;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 403) {
    super(message);
    this.status = status;
  }
}
