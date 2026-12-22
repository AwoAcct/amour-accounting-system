import crypto from "crypto";
import {
  allocateDuesWaterfall,
  buildDuesMatrixForYear,
  calculateExpectedMonthDues,
  calculateTotalExpectedDues,
  DEFAULT_FEE_PLAN,
  getPaidAmountByMonth,
} from "../domain/dues";
import { computeFundBalancesForYear } from "../domain/financials";
import { computeNextMonth, getFiscalYearFromDate, getMonthFromDate } from "../domain/fiscal";
import { isPermissionLocked, validateMinimumAuthorities } from "../domain/permissions";
import {
  generateInitialPassword,
  hashPassword,
  isValidLoginId,
  isValidPassword,
  loginIdToInternalEmail,
  verifyPassword,
} from "../security/password";
import { verifyTotpCode } from "../security/totp";
import type {
  AccountingRequest,
  Attachment,
  AuditLog,
  Budget,
  Category,
  DuesPayment,
  FeePlan,
  FiscalYear,
  Fund,
  FundCarryover,
  Member,
  MemberCategory,
  MemberPeriod,
  MemberPeriodStatus,
  Operation,
  RefundMethod,
  RefundStatus,
  ReportNote,
  RequestType,
  Role,
  RolePermission,
  SystemSettings,
  Transaction,
  TransactionType,
} from "../types";
import {
  createSignedAttachmentUrl,
  mutateLocalDb,
  readLocalDb,
  saveLocalUpload,
  writeLocalDb,
} from "./local-store";
import type { DatabaseState } from "./seed";
import { createSupabaseAnonClient, getSupabaseAdmin, isSupabaseConfigured } from "./supabase-client";

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;

export interface ActorContext {
  id: string;
  name: string;
  role: Role;
  is_admin: boolean;
}

function addAuditLogToState(
  db: DatabaseState,
  actor: Pick<ActorContext, "id" | "name"> | null,
  action: string,
  target_type: string,
  target_id: string | null,
  before_data: Record<string, unknown> | null,
  after_data: Record<string, unknown> | null,
  is_self_approval = false
): AuditLog {
  const entry: AuditLog = {
    id: crypto.randomUUID(),
    actor_id: actor?.id ?? null,
    actor_name: actor?.name ?? "システム",
    action,
    target_type,
    target_id,
    before_data,
    after_data,
    is_self_approval,
    created_at: new Date().toISOString(),
  };
  db.audit_logs.unshift(entry);
  return entry;
}

async function insertSupabaseAuditLog(
  actor: Pick<ActorContext, "id" | "name"> | null,
  action: string,
  target_type: string,
  target_id: string | null,
  before_data: Record<string, unknown> | null,
  after_data: Record<string, unknown> | null,
  is_self_approval = false
) {
  const admin = getSupabaseAdmin();
  await admin.from("audit_logs").insert({
    actor_id: actor?.id ?? null,
    actor_name: actor?.name ?? "システム",
    action,
    target_type,
    target_id,
    before_data,
    after_data,
    is_self_approval,
  });
}

export class DataRepository {
  get mode(): "supabase" | "local" {
    return isSupabaseConfigured() ? "supabase" : "local";
  }

  async getFullSnapshot(): Promise<DatabaseState> {
    if (this.mode === "local") {
      return readLocalDb();
    }
    const admin = getSupabaseAdmin();
    const [
      members,
      member_periods,
      fiscal_years,
      funds,
      fund_carryovers,
      fee_plans,
      categories,
      budgets,
      requests,
      attachments,
      transactions,
      dues_payments,
      report_notes,
      role_permissions,
      audit_logs,
      settingsRows,
    ] = await Promise.all([
      admin.from("members").select("*").order("created_at", { ascending: true }),
      admin.from("member_periods").select("*").order("start_month", { ascending: true }),
      admin.from("fiscal_years").select("*").order("year", { ascending: false }),
      admin.from("funds").select("*").order("sort_order", { ascending: true }),
      admin.from("fund_carryovers").select("*"),
      admin.from("fee_plans").select("*"),
      admin.from("categories").select("*").order("sort_order", { ascending: true }),
      admin.from("budgets").select("*"),
      admin.from("requests").select("*").order("created_at", { ascending: false }),
      admin.from("attachments").select("*").order("created_at", { ascending: true }),
      admin.from("transactions").select("*").order("transaction_date", { ascending: false }),
      admin.from("dues_payments").select("*").order("paid_date", { ascending: false }),
      admin.from("report_notes").select("*"),
      admin.from("role_permissions").select("*"),
      admin.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(500),
      admin.from("system_settings").select("*"),
    ]);

    const settingsMap = new Map<string, unknown>(
      (settingsRows.data ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value])
    );

    return {
      members: (members.data ?? []) as Member[],
      member_periods: (member_periods.data ?? []) as MemberPeriod[],
      fiscal_years: (fiscal_years.data ?? []) as FiscalYear[],
      funds: (funds.data ?? []) as Fund[],
      fund_carryovers: (fund_carryovers.data ?? []) as FundCarryover[],
      fee_plans: (fee_plans.data ?? []) as FeePlan[],
      categories: (categories.data ?? []) as Category[],
      budgets: (budgets.data ?? []) as Budget[],
      requests: (requests.data ?? []) as AccountingRequest[],
      attachments: (attachments.data ?? []) as Attachment[],
      transactions: (transactions.data ?? []) as Transaction[],
      dues_payments: (dues_payments.data ?? []) as DuesPayment[],
      report_notes: (report_notes.data ?? []) as ReportNote[],
      role_permissions: (role_permissions.data ?? []) as RolePermission[],
      audit_logs: (audit_logs.data ?? []) as AuditLog[],
      system_settings: {
        maintenance_mode: (settingsMap.get("maintenance_mode") as SystemSettings["maintenance_mode"]) ?? {
          enabled: false,
          message: "現在メンテナンス中です。",
        },
        email_notifications: (settingsMap.get(
          "email_notifications"
        ) as SystemSettings["email_notifications"]) ?? {
          enabled: true,
          from: process.env.MAIL_FROM || "accounting@amour-wind.example.com",
        },
        handover_checklist:
          (settingsMap.get("handover_checklist") as Record<string, boolean>) ?? {},
      },
    };
  }

  // ===========================================================================
  // Auth
  // ===========================================================================
  async authenticate(loginId: string, password: string, totpCode?: string): Promise<
    | { ok: true; member: Member }
    | { ok: false; requireTotp?: boolean; error: string }
  > {
    const cleanedId = loginId.trim();
    const db = await this.getFullSnapshot();
    const member = db.members.find((m) => m.login_id.toLowerCase() === cleanedId.toLowerCase());
    if (!member) {
      return { ok: false, error: "ログインIDまたはパスワードが正しくありません" };
    }
    if (member.status !== "active") {
      return { ok: false, error: "このアカウントは退団済みのためログインできません" };
    }
    if (member.locked_until && new Date(member.locked_until).getTime() > Date.now()) {
      const mins = Math.ceil((new Date(member.locked_until).getTime() - Date.now()) / 60000);
      return {
        ok: false,
        error: `ログイン失敗が続いたため一時制限中です（あと約${mins}分お待ちください）`,
      };
    }

    let passwordValid = false;
    if (this.mode === "local") {
      passwordValid = Boolean(member.password_hash && verifyPassword(password, member.password_hash));
    } else {
      const anon = createSupabaseAnonClient();
      const { error } = await anon.auth.signInWithPassword({
        email: loginIdToInternalEmail(member.login_id),
        password,
      });
      passwordValid = !error;
    }

    if (!passwordValid) {
      const nextAttempts = (member.failed_login_attempts ?? 0) + 1;
      const lockedUntil =
        nextAttempts >= MAX_FAILED_LOGINS
          ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000).toISOString()
          : null;
      await this.updateLoginAttemptState(member.id, nextAttempts, lockedUntil);
      return {
        ok: false,
        error:
          nextAttempts >= MAX_FAILED_LOGINS
            ? `ログインに${MAX_FAILED_LOGINS}回連続で失敗したため、${LOCKOUT_MINUTES}分間ログインを制限します`
            : "ログインIDまたはパスワードが正しくありません",
      };
    }

    // Two-Factor Authentication check if enabled
    if (member.totp_enabled && member.totp_secret) {
      if (!totpCode) {
        return { ok: false, requireTotp: true, error: "二要素認証コード（6桁）を入力してください" };
      }
      if (!verifyTotpCode(member.totp_secret, totpCode)) {
        return { ok: false, requireTotp: true, error: "認証コードが正しくありません" };
      }
    }

    await this.updateLoginAttemptState(member.id, 0, null);
    return { ok: true, member };
  }

  private async updateLoginAttemptState(memberId: string, attempts: number, lockedUntil: string | null) {
    if (this.mode === "local") {
      mutateLocalDb((db) => {
        const m = db.members.find((x) => x.id === memberId);
        if (m) {
          m.failed_login_attempts = attempts;
          m.locked_until = lockedUntil;
        }
      });
    } else {
      const admin = getSupabaseAdmin();
      await admin
        .from("members")
        .update({ failed_login_attempts: attempts, locked_until: lockedUntil })
        .eq("id", memberId);
    }
  }

  private formatAuthError(message: string): string {
    const match = message.match(/at least (\d+) characters/i);
    if (match) {
      return `Supabaseの認証設定により、パスワードは${match[1]}文字以上が必要です（Supabase管理画面の Authentication → Sign In / Providers → Minimum password length から変更できます）。`;
    }
    return message;
  }

  async changeOwnPassword(memberId: string, currentPassword: string, newPassword: string): Promise<void> {
    if (!isValidPassword(newPassword)) {
      throw new Error("新しいパスワードを入力してください");
    }
    const db = await this.getFullSnapshot();
    const member = db.members.find((m) => m.id === memberId);
    if (!member) throw new Error("団員が見つかりません");

    if (this.mode === "local") {
      if (!member.password_hash || !verifyPassword(currentPassword, member.password_hash)) {
        throw new Error("現在のパスワードが正しくありません");
      }
      mutateLocalDb((state) => {
        const target = state.members.find((m) => m.id === memberId);
        if (!target) return;
        target.password_hash = hashPassword(newPassword);
        target.must_change_password = false;
        target.updated_at = new Date().toISOString();
        addAuditLogToState(
          state,
          { id: target.id, name: target.name },
          "member.change_password",
          "member",
          target.id,
          null,
          { changed: true }
        );
      });
    } else {
      const anon = createSupabaseAnonClient();
      const { error: signInErr } = await anon.auth.signInWithPassword({
        email: loginIdToInternalEmail(member.login_id),
        password: currentPassword,
      });
      if (signInErr) throw new Error("現在のパスワードが正しくありません");
      const admin = getSupabaseAdmin();
      if (member.auth_user_id) {
        const { error: updateErr } = await admin.auth.admin.updateUserById(member.auth_user_id, {
          password: newPassword,
        });
        if (updateErr) throw new Error(this.formatAuthError(updateErr.message));
      }
      await admin
        .from("members")
        .update({ must_change_password: false, updated_at: new Date().toISOString() })
        .eq("id", memberId);
      await insertSupabaseAuditLog(
        { id: member.id, name: member.name },
        "member.change_password",
        "member",
        member.id,
        null,
        { changed: true }
      );
    }
  }

  async updateOwnBankAccountInfo(memberId: string, bankAccountInfo: string | null): Promise<void> {
    const trimmed = bankAccountInfo?.trim() || null;
    const now = new Date().toISOString();
    if (this.mode === "local") {
      mutateLocalDb((db) => {
        const m = db.members.find((x) => x.id === memberId);
        if (!m) throw new Error("団員が見つかりません");
        m.bank_account_info = trimmed;
        m.updated_at = now;
      });
    } else {
      const admin = getSupabaseAdmin();
      const { error } = await admin
        .from("members")
        .update({ bank_account_info: trimmed, updated_at: now })
        .eq("id", memberId);
      if (error) throw new Error(error.message);
    }
  }

  async saveTotpSetting(memberId: string, secret: string | null, enabled: boolean): Promise<void> {
    const now = new Date().toISOString();
    if (this.mode === "local") {
      mutateLocalDb((db) => {
        const m = db.members.find((x) => x.id === memberId);
        if (!m) throw new Error("団員が見つかりません");
        m.totp_secret = secret;
        m.totp_enabled = enabled;
        m.updated_at = now;
        addAuditLogToState(
          db,
          { id: m.id, name: m.name },
          enabled ? "member.totp_enable" : "member.totp_disable",
          "member",
          m.id,
          null,
          { totp_enabled: enabled }
        );
      });
    } else {
      const admin = getSupabaseAdmin();
      await admin
        .from("members")
        .update({ totp_secret: secret, totp_enabled: enabled, updated_at: now })
        .eq("id", memberId);
    }
  }

  // ===========================================================================
  // Members & Periods
  // ===========================================================================
  async createMember(
    actor: ActorContext,
    input: {
      login_id: string;
      name: string;
      part: string;
      role: Role;
      join_date: string;
      category: MemberCategory;
      notification_email?: string | null;
      initial_password?: string | null;
      dues_exempt?: boolean;
      entrance_fee_exempt?: boolean;
      exempt_months?: string[];
    }
  ): Promise<{ member: Member; initialPassword: string }> {
    const loginId = input.login_id.trim();
    if (!isValidLoginId(loginId)) {
      throw new Error("ログインIDは半角英数字・ハイフン・アンダースコアで入力してください");
    }
    const db = await this.getFullSnapshot();
    if (db.members.some((m) => m.login_id.toLowerCase() === loginId.toLowerCase())) {
      throw new Error("このログインIDはすでに使用されています");
    }

    const customPassword = input.initial_password?.trim();
    if (customPassword && !isValidPassword(customPassword)) {
      throw new Error("初期パスワードを入力してください");
    }
    const initialPassword = customPassword || generateInitialPassword(12);
    const now = new Date().toISOString();
    const startMonth = input.join_date.slice(0, 7);
    const notifEmail =
      input.role === "会計" || input.role === "会計補佐"
        ? (input.notification_email?.trim() || null)
        : null;

    if (this.mode === "local") {
      const newMember: Member = {
        id: crypto.randomUUID(),
        login_id: loginId,
        password_hash: hashPassword(initialPassword),
        name: input.name.trim(),
        part: input.part.trim(),
        role: input.role,
        is_admin: false,
        dues_exempt: Boolean(input.dues_exempt),
        entrance_fee_exempt: Boolean(input.entrance_fee_exempt),
        exempt_months: (input.exempt_months ?? []).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort(),
        join_date: input.join_date,
        leave_date: null,
        status: "active",
        notification_email: notifEmail,
        must_change_password: true,
        failed_login_attempts: 0,
        locked_until: null,
        totp_secret: null,
        totp_enabled: false,
        created_at: now,
        updated_at: now,
      };
      const period: MemberPeriod = {
        id: crypto.randomUUID(),
        member_id: newMember.id,
        start_month: startMonth,
        end_month: null,
        status: "在団",
        category: input.category,
        created_at: now,
      };
      mutateLocalDb((state) => {
        state.members.push(newMember);
        state.member_periods.push(period);
        addAuditLogToState(
          state,
          actor,
          "member.create",
          "member",
          newMember.id,
          null,
          { login_id: loginId, name: newMember.name, part: newMember.part, role: newMember.role, category: input.category }
        );
      });
      return { member: newMember, initialPassword };
    } else {
      const admin = getSupabaseAdmin();
      const { data: authData, error: authErr } = await admin.auth.admin.createUser({
        email: loginIdToInternalEmail(loginId),
        password: initialPassword,
        email_confirm: true,
      });
      if (authErr || !authData.user) {
        throw new Error(this.formatAuthError(authErr?.message || "認証アカウントの作成に失敗しました"));
      }
      const { data: created, error: memErr } = await admin
        .from("members")
        .insert({
          auth_user_id: authData.user.id,
          login_id: loginId,
          name: input.name.trim(),
          part: input.part.trim(),
          role: input.role,
          is_admin: false,
          dues_exempt: Boolean(input.dues_exempt),
          entrance_fee_exempt: Boolean(input.entrance_fee_exempt),
          exempt_months: (input.exempt_months ?? []).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort(),
          join_date: input.join_date,
          status: "active",
          notification_email: notifEmail,
          must_change_password: true,
        })
        .select("*")
        .single();
      if (memErr || !created) throw new Error(memErr?.message || "団員登録に失敗しました");

      await admin.from("member_periods").insert({
        member_id: created.id,
        start_month: startMonth,
        end_month: null,
        status: "在団",
        category: input.category,
      });

      await insertSupabaseAuditLog(actor, "member.create", "member", created.id, null, {
        login_id: loginId,
        name: created.name,
        role: created.role,
        category: input.category,
      });
      return { member: created as Member, initialPassword };
    }
  }

  async updateMember(
    actor: ActorContext,
    memberId: string,
    patch: {
      login_id?: string;
      name?: string;
      part?: string;
      role?: Role;
      join_date?: string;
      leave_date?: string | null;
      status?: "active" | "resigned";
      notification_email?: string | null;
      dues_exempt?: boolean;
      entrance_fee_exempt?: boolean;
      exempt_months?: string[];
    }
  ): Promise<Member> {
    const db = await this.getFullSnapshot();
    const existing = db.members.find((m) => m.id === memberId);
    if (!existing) throw new Error("団員が見つかりません");

    let nextLoginId = existing.login_id;
    let loginIdChanged = false;
    if (patch.login_id !== undefined) {
      const trimmedLoginId = patch.login_id.trim();
      if (trimmedLoginId !== existing.login_id) {
        if (!isValidLoginId(trimmedLoginId)) {
          throw new Error("ログインIDは半角英数字・ハイフン・アンダースコアで入力してください");
        }
        if (
          db.members.some(
            (m) => m.id !== memberId && m.login_id.toLowerCase() === trimmedLoginId.toLowerCase()
          )
        ) {
          throw new Error("このログインIDはすでに使用されています");
        }
        nextLoginId = trimmedLoginId;
        loginIdChanged = true;
      }
    }

    const nextExemptMonths =
      patch.exempt_months !== undefined
        ? Array.from(new Set(patch.exempt_months.filter((m) => /^\d{4}-\d{2}$/.test(m)))).sort()
        : (existing.exempt_months ?? []);

    const updatedCandidate: Member = {
      ...existing,
      login_id: nextLoginId,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      part: patch.part !== undefined ? patch.part.trim() : existing.part,
      role: patch.role ?? existing.role,
      dues_exempt: patch.dues_exempt !== undefined ? Boolean(patch.dues_exempt) : Boolean(existing.dues_exempt),
      entrance_fee_exempt:
        patch.entrance_fee_exempt !== undefined
          ? Boolean(patch.entrance_fee_exempt)
          : Boolean(existing.entrance_fee_exempt),
      exempt_months: nextExemptMonths,
      join_date: patch.join_date ?? existing.join_date,
      leave_date: patch.leave_date !== undefined ? patch.leave_date : existing.leave_date,
      status: patch.status ?? existing.status,
      notification_email:
        (patch.role ?? existing.role) === "会計" || (patch.role ?? existing.role) === "会計補佐"
          ? patch.notification_email !== undefined
            ? patch.notification_email?.trim() || null
            : existing.notification_email
          : null,
      updated_at: new Date().toISOString(),
    };

    // 安全策: 会計0名・会計/補佐0名・管理者0名にならないことを検証
    const simulatedMembers = db.members.map((m) => (m.id === memberId ? updatedCandidate : m));
    validateMinimumAuthorities(simulatedMembers);

    const beforeData = {
      login_id: existing.login_id,
      name: existing.name,
      part: existing.part,
      role: existing.role,
      dues_exempt: Boolean(existing.dues_exempt),
      entrance_fee_exempt: Boolean(existing.entrance_fee_exempt),
      exempt_months: existing.exempt_months ?? [],
      status: existing.status,
      leave_date: existing.leave_date,
      notification_email: existing.notification_email,
    };
    const afterData = {
      login_id: updatedCandidate.login_id,
      name: updatedCandidate.name,
      part: updatedCandidate.part,
      role: updatedCandidate.role,
      dues_exempt: Boolean(updatedCandidate.dues_exempt),
      entrance_fee_exempt: Boolean(updatedCandidate.entrance_fee_exempt),
      exempt_months: updatedCandidate.exempt_months ?? [],
      status: updatedCandidate.status,
      leave_date: updatedCandidate.leave_date,
      notification_email: updatedCandidate.notification_email,
    };

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        const idx = state.members.findIndex((m) => m.id === memberId);
        if (idx >= 0) state.members[idx] = updatedCandidate;
        // 退団時、開いている在籍期間に終了月を設定
        if (updatedCandidate.status === "resigned" && updatedCandidate.leave_date) {
          const leaveYm = updatedCandidate.leave_date.slice(0, 7);
          for (const p of state.member_periods) {
            if (p.member_id === memberId && !p.end_month) {
              p.end_month = leaveYm;
            }
          }
        }
        addAuditLogToState(state, actor, "member.update", "member", memberId, beforeData, afterData);
      });
    } else {
      const admin = getSupabaseAdmin();
      if (loginIdChanged && existing.auth_user_id) {
        const { error: authUpdateErr } = await admin.auth.admin.updateUserById(existing.auth_user_id, {
          email: loginIdToInternalEmail(updatedCandidate.login_id),
          email_confirm: true,
        });
        if (authUpdateErr) {
          throw new Error(`ログインIDの認証情報更新に失敗しました: ${authUpdateErr.message}`);
        }
      }
      const { error } = await admin
        .from("members")
        .update({
          login_id: updatedCandidate.login_id,
          name: updatedCandidate.name,
          part: updatedCandidate.part,
          role: updatedCandidate.role,
          dues_exempt: Boolean(updatedCandidate.dues_exempt),
          entrance_fee_exempt: Boolean(updatedCandidate.entrance_fee_exempt),
          exempt_months: updatedCandidate.exempt_months ?? [],
          join_date: updatedCandidate.join_date,
          leave_date: updatedCandidate.leave_date,
          status: updatedCandidate.status,
          notification_email: updatedCandidate.notification_email,
          updated_at: updatedCandidate.updated_at,
        })
        .eq("id", memberId);
      if (error) {
        // members更新失敗時はAuth側のメールアドレスを元に戻す
        if (loginIdChanged && existing.auth_user_id) {
          await admin.auth.admin.updateUserById(existing.auth_user_id, {
            email: loginIdToInternalEmail(existing.login_id),
            email_confirm: true,
          });
        }
        throw new Error(error.message);
      }
      if (updatedCandidate.status === "resigned" && updatedCandidate.leave_date) {
        await admin
          .from("member_periods")
          .update({ end_month: updatedCandidate.leave_date.slice(0, 7) })
          .eq("member_id", memberId)
          .is("end_month", null);
      }
      await insertSupabaseAuditLog(actor, "member.update", "member", memberId, beforeData, afterData);
    }

    return updatedCandidate;
  }

  async reissuePassword(
    actor: ActorContext,
    memberId: string,
    customPassword?: string | null
  ): Promise<{ initialPassword: string }> {
    const db = await this.getFullSnapshot();
    const target = db.members.find((m) => m.id === memberId);
    if (!target) throw new Error("団員が見つかりません");
    const trimmed = customPassword?.trim();
    if (trimmed && !isValidPassword(trimmed)) {
      throw new Error("パスワードを入力してください");
    }
    const newPassword = trimmed || generateInitialPassword(12);
    const now = new Date().toISOString();

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        const m = state.members.find((x) => x.id === memberId);
        if (!m) return;
        m.password_hash = hashPassword(newPassword);
        m.must_change_password = true;
        m.failed_login_attempts = 0;
        m.locked_until = null;
        m.updated_at = now;
        addAuditLogToState(state, actor, "member.reissue_password", "member", memberId, null, {
          target_name: m.name,
        });
      });
    } else {
      const admin = getSupabaseAdmin();
      if (target.auth_user_id) {
        const { error } = await admin.auth.admin.updateUserById(target.auth_user_id, {
          password: newPassword,
        });
        if (error) throw new Error(this.formatAuthError(error.message));
      }
      await admin
        .from("members")
        .update({
          must_change_password: true,
          failed_login_attempts: 0,
          locked_until: null,
          updated_at: now,
        })
        .eq("id", memberId);
      await insertSupabaseAuditLog(actor, "member.reissue_password", "member", memberId, null, {
        target_name: target.name,
      });
    }
    return { initialPassword: newPassword };
  }

  async addMemberPeriod(
    actor: ActorContext,
    memberId: string,
    input: { start_month: string; end_month?: string | null; status: MemberPeriodStatus; category: MemberCategory }
  ): Promise<{ period: MemberPeriod; autoResumedPeriod: MemberPeriod | null }> {
    if (!/^\d{4}-\d{2}$/.test(input.start_month)) {
      throw new Error("開始月は YYYY-MM 形式で指定してください");
    }
    const normalizedEndMonth = input.end_month ? input.end_month.trim() : null;
    if (normalizedEndMonth && !/^\d{4}-\d{2}$/.test(normalizedEndMonth)) {
      throw new Error("終了月は YYYY-MM 形式で指定してください");
    }
    if (normalizedEndMonth && normalizedEndMonth < input.start_month) {
      throw new Error("終了月は開始月以降を指定してください");
    }
    const prevMonth = computePreviousMonth(input.start_month);
    const now = new Date().toISOString();
    const db = await this.getFullSnapshot();
    const member = db.members.find((m) => m.id === memberId);
    const existingPeriods = db.member_periods.filter((p) => p.member_id === memberId);

    // 開始月より前から始まり、今回の開始月以降まで続いている期間を前月で締める
    const periodsToClose = existingPeriods.filter(
      (p) => p.start_month < input.start_month && (!p.end_month || p.end_month >= input.start_month)
    );
    const sameMonthExisting = existingPeriods.find((p) => p.start_month === input.start_month) ?? null;

    const newPeriod: MemberPeriod = {
      id: sameMonthExisting?.id ?? crypto.randomUUID(),
      member_id: memberId,
      start_month: input.start_month,
      end_month: normalizedEndMonth,
      status: input.status,
      category: input.category,
      created_at: now,
    };

    // 休団期間に終了月が指定された場合、終了月の翌月から自動で「在団」期間を作成する
    let autoResumedPeriod: MemberPeriod | null = null;
    if (input.status === "休団" && normalizedEndMonth) {
      const resumeMonth = computeNextMonth(normalizedEndMonth);
      const leaveYm =
        member?.status === "resigned" && member.leave_date ? member.leave_date.slice(0, 7) : null;
      const canResume = !leaveYm || leaveYm >= resumeMonth;

      if (canResume) {
        const closedIds = new Set(periodsToClose.map((p) => p.id));
        const alreadyCovered = existingPeriods.some((p) => {
          if (closedIds.has(p.id) || (sameMonthExisting && p.id === sameMonthExisting.id)) return false;
          return p.start_month <= resumeMonth && (!p.end_month || p.end_month >= resumeMonth);
        });

        if (!alreadyCovered) {
          const nextScheduled = existingPeriods
            .filter(
              (p) =>
                !closedIds.has(p.id) &&
                (!sameMonthExisting || p.id !== sameMonthExisting.id) &&
                p.start_month > resumeMonth
            )
            .sort((a, b) => a.start_month.localeCompare(b.start_month))[0];

          let resumeEndMonth: string | null = nextScheduled
            ? computePreviousMonth(nextScheduled.start_month)
            : null;
          if (leaveYm && (!resumeEndMonth || leaveYm < resumeEndMonth)) {
            resumeEndMonth = leaveYm;
          }

          autoResumedPeriod = {
            id: crypto.randomUUID(),
            member_id: memberId,
            start_month: resumeMonth,
            end_month: resumeEndMonth,
            status: "在団",
            category: input.category,
            created_at: new Date(Date.now() + 1).toISOString(),
          };
        }
      }
    }

    const auditAfter = {
      start_month: input.start_month,
      end_month: normalizedEndMonth,
      status: input.status,
      category: input.category,
      ...(autoResumedPeriod ? { auto_resumed_start_month: autoResumedPeriod.start_month } : {}),
    };

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        for (const closeTarget of periodsToClose) {
          const target = state.member_periods.find((p) => p.id === closeTarget.id);
          if (target) target.end_month = prevMonth;
        }
        if (sameMonthExisting) {
          const target = state.member_periods.find((p) => p.id === sameMonthExisting.id);
          if (target) {
            target.end_month = normalizedEndMonth;
            target.status = input.status;
            target.category = input.category;
            target.created_at = now;
          }
        } else {
          state.member_periods.push(newPeriod);
        }
        if (autoResumedPeriod) {
          state.member_periods.push(autoResumedPeriod);
        }
        addAuditLogToState(state, actor, "member_period.add", "member", memberId, null, auditAfter);
      });
    } else {
      const admin = getSupabaseAdmin();
      for (const closeTarget of periodsToClose) {
        const { error: closeErr } = await admin
          .from("member_periods")
          .update({ end_month: prevMonth })
          .eq("id", closeTarget.id);
        if (closeErr) throw new Error(closeErr.message);
      }

      if (sameMonthExisting) {
        const { error } = await admin
          .from("member_periods")
          .update({
            end_month: normalizedEndMonth,
            status: input.status,
            category: input.category,
            created_at: now,
          })
          .eq("id", sameMonthExisting.id);
        if (error) throw new Error(error.message);
      } else {
        const { error } = await admin.from("member_periods").insert(newPeriod);
        if (error) throw new Error(error.message);
      }

      if (autoResumedPeriod) {
        const { error: resumeErr } = await admin.from("member_periods").insert(autoResumedPeriod);
        if (resumeErr) throw new Error(resumeErr.message);
      }

      await insertSupabaseAuditLog(actor, "member_period.add", "member", memberId, null, auditAfter);
    }
    return { period: newPeriod, autoResumedPeriod };
  }

  async updateMemberPeriod(
    actor: ActorContext,
    memberId: string,
    periodId: string,
    input: { start_month: string; end_month?: string | null; status: MemberPeriodStatus; category: MemberCategory }
  ): Promise<{ period: MemberPeriod; autoResumedPeriod: MemberPeriod | null }> {
    if (!/^\d{4}-\d{2}$/.test(input.start_month)) {
      throw new Error("開始月は YYYY-MM 形式で指定してください");
    }
    const normalizedEndMonth = input.end_month ? input.end_month.trim() : null;
    if (normalizedEndMonth && !/^\d{4}-\d{2}$/.test(normalizedEndMonth)) {
      throw new Error("終了月は YYYY-MM 形式で指定してください");
    }
    if (normalizedEndMonth && normalizedEndMonth < input.start_month) {
      throw new Error("終了月は開始月以降を指定してください");
    }

    const db = await this.getFullSnapshot();
    const member = db.members.find((m) => m.id === memberId);
    const memberPeriods = db.member_periods.filter((p) => p.member_id === memberId);
    const target = memberPeriods.find((p) => p.id === periodId);
    if (!target) {
      throw new Error("指定された在籍期間が見つかりません");
    }
    if (memberPeriods.some((p) => p.id !== periodId && p.start_month === input.start_month)) {
      throw new Error("同じ開始月の在籍期間がすでに存在します");
    }

    const updatedPeriod: MemberPeriod = {
      ...target,
      start_month: input.start_month,
      end_month: normalizedEndMonth,
      status: input.status,
      category: input.category,
    };

    // 編集で「休団＋終了月あり」になり、翌月以降をカバーする期間が無い場合は自動で「在団」期間を作成
    let autoResumedPeriod: MemberPeriod | null = null;
    if (input.status === "休団" && normalizedEndMonth) {
      const resumeMonth = computeNextMonth(normalizedEndMonth);
      const leaveYm =
        member?.status === "resigned" && member.leave_date ? member.leave_date.slice(0, 7) : null;
      const canResume = !leaveYm || leaveYm >= resumeMonth;

      if (canResume) {
        const others = memberPeriods.filter((p) => p.id !== periodId);
        const alreadyCovered = others.some(
          (p) => p.start_month <= resumeMonth && (!p.end_month || p.end_month >= resumeMonth)
        );
        if (!alreadyCovered) {
          const nextScheduled = others
            .filter((p) => p.start_month > resumeMonth)
            .sort((a, b) => a.start_month.localeCompare(b.start_month))[0];
          let resumeEndMonth: string | null = nextScheduled
            ? computePreviousMonth(nextScheduled.start_month)
            : null;
          if (leaveYm && (!resumeEndMonth || leaveYm < resumeEndMonth)) {
            resumeEndMonth = leaveYm;
          }
          autoResumedPeriod = {
            id: crypto.randomUUID(),
            member_id: memberId,
            start_month: resumeMonth,
            end_month: resumeEndMonth,
            status: "在団",
            category: input.category,
            created_at: new Date().toISOString(),
          };
        }
      }
    }

    const beforeData = {
      id: target.id,
      start_month: target.start_month,
      end_month: target.end_month ?? null,
      status: target.status,
      category: target.category,
    };
    const afterData = {
      id: updatedPeriod.id,
      start_month: updatedPeriod.start_month,
      end_month: updatedPeriod.end_month ?? null,
      status: updatedPeriod.status,
      category: updatedPeriod.category,
      ...(autoResumedPeriod ? { auto_resumed_start_month: autoResumedPeriod.start_month } : {}),
    };

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        const p = state.member_periods.find((x) => x.id === periodId && x.member_id === memberId);
        if (p) {
          p.start_month = updatedPeriod.start_month;
          p.end_month = updatedPeriod.end_month;
          p.status = updatedPeriod.status;
          p.category = updatedPeriod.category;
        }
        if (autoResumedPeriod) {
          state.member_periods.push(autoResumedPeriod);
        }
        addAuditLogToState(state, actor, "member_period.update", "member", memberId, beforeData, afterData);
      });
    } else {
      const admin = getSupabaseAdmin();
      const { error } = await admin
        .from("member_periods")
        .update({
          start_month: updatedPeriod.start_month,
          end_month: updatedPeriod.end_month,
          status: updatedPeriod.status,
          category: updatedPeriod.category,
        })
        .eq("id", periodId)
        .eq("member_id", memberId);
      if (error) throw new Error(error.message);

      if (autoResumedPeriod) {
        const { error: resumeErr } = await admin.from("member_periods").insert(autoResumedPeriod);
        if (resumeErr) throw new Error(resumeErr.message);
      }
      await insertSupabaseAuditLog(actor, "member_period.update", "member", memberId, beforeData, afterData);
    }

    return { period: updatedPeriod, autoResumedPeriod };
  }

  async deleteMemberPeriod(actor: ActorContext, memberId: string, periodId: string): Promise<void> {
    const db = await this.getFullSnapshot();
    const memberPeriods = db.member_periods.filter((p) => p.member_id === memberId);
    const target = memberPeriods.find((p) => p.id === periodId);
    if (!target) {
      throw new Error("指定された在籍期間が見つかりません");
    }
    if (memberPeriods.length <= 1) {
      throw new Error("最低1つの在籍期間が必要です。先に正しい期間を追加してから不要な期間を削除してください。");
    }

    const member = db.members.find((m) => m.id === memberId);
    const remaining = memberPeriods
      .filter((p) => p.id !== periodId)
      .sort((a, b) => b.start_month.localeCompare(a.start_month) || b.created_at.localeCompare(a.created_at));
    const shouldReopenLatest =
      !target.end_month && member?.status === "active" && remaining.length > 0 && remaining[0].end_month !== null;

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        state.member_periods = state.member_periods.filter((p) => p.id !== periodId);
        if (shouldReopenLatest) {
          const latest = state.member_periods.find((p) => p.id === remaining[0].id);
          if (latest) latest.end_month = null;
        }
        addAuditLogToState(
          state,
          actor,
          "member_period.delete",
          "member",
          memberId,
          {
            id: target.id,
            start_month: target.start_month,
            end_month: target.end_month ?? null,
            status: target.status,
            category: target.category,
          },
          shouldReopenLatest ? { reopened_period_id: remaining[0].id } : null
        );
      });
    } else {
      const admin = getSupabaseAdmin();
      const { error } = await admin
        .from("member_periods")
        .delete()
        .eq("id", periodId)
        .eq("member_id", memberId);
      if (error) throw new Error(error.message);
      if (shouldReopenLatest) {
        await admin.from("member_periods").update({ end_month: null }).eq("id", remaining[0].id);
      }
      await insertSupabaseAuditLog(
        actor,
        "member_period.delete",
        "member",
        memberId,
        {
          id: target.id,
          start_month: target.start_month,
          end_month: target.end_month ?? null,
          status: target.status,
          category: target.category,
        },
        null
      );
    }
  }

  async bulkUpdateCategories(
    actor: ActorContext,
    effectiveMonth: string,
    updates: Array<{ member_id: string; category: MemberCategory; status: MemberPeriodStatus }>
  ): Promise<number> {
    let count = 0;
    for (const item of updates) {
      await this.addMemberPeriod(actor, item.member_id, {
        start_month: effectiveMonth,
        end_month: null,
        status: item.status,
        category: item.category,
      });
      count++;
    }
    return count;
  }

  // ===========================================================================
  // Permissions & Admin Status (会計のみ)
  // ===========================================================================
  async updateRolePermissions(
    actor: ActorContext,
    updates: Array<{ role: Role; operation: Operation; allowed: boolean }>
  ): Promise<void> {
    if (actor.role !== "会計") {
      throw new Error("権限設定の変更は「会計」のみ行えます");
    }
    const now = new Date().toISOString();
    const sanitized = updates.map((u) => {
      const lock = isPermissionLocked(u.role, u.operation);
      return {
        role: u.role,
        operation: u.operation,
        allowed: lock.locked ? lock.fixedValue : u.allowed,
        updated_by: actor.id,
        updated_at: now,
      };
    });

    const db = await this.getFullSnapshot();
    const beforeSummary = db.role_permissions.map((r) => `${r.role}:${r.operation}=${r.allowed ? "○" : "×"}`);
    const afterSummary = sanitized.map((r) => `${r.role}:${r.operation}=${r.allowed ? "○" : "×"}`);

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        for (const item of sanitized) {
          const existing = state.role_permissions.find(
            (r) => r.role === item.role && r.operation === item.operation
          );
          if (existing) {
            existing.allowed = item.allowed;
            existing.updated_by = actor.id;
            existing.updated_at = now;
          } else {
            state.role_permissions.push(item);
          }
        }
        addAuditLogToState(
          state,
          actor,
          "permissions.update",
          "role_permissions",
          "matrix",
          { count: beforeSummary.length },
          { changed: afterSummary.filter((x) => !beforeSummary.includes(x)) }
        );
      });
    } else {
      const admin = getSupabaseAdmin();
      const { error } = await admin.from("role_permissions").upsert(sanitized, {
        onConflict: "role,operation",
      });
      if (error) throw new Error(error.message);
      await insertSupabaseAuditLog(
        actor,
        "permissions.update",
        "role_permissions",
        "matrix",
        { count: beforeSummary.length },
        { changed: afterSummary.filter((x) => !beforeSummary.includes(x)) }
      );
    }
  }

  async setMemberAdminStatus(actor: ActorContext, memberId: string, isAdmin: boolean): Promise<void> {
    if (actor.role !== "会計") {
      throw new Error("管理者ステータスの付与・解除は「会計」のみ行えます");
    }
    const db = await this.getFullSnapshot();
    const target = db.members.find((m) => m.id === memberId);
    if (!target) throw new Error("団員が見つかりません");

    const simulated = db.members.map((m) => (m.id === memberId ? { ...m, is_admin: isAdmin } : m));
    validateMinimumAuthorities(simulated);

    const now = new Date().toISOString();
    if (this.mode === "local") {
      mutateLocalDb((state) => {
        const m = state.members.find((x) => x.id === memberId);
        if (!m) return;
        const before = { is_admin: m.is_admin };
        m.is_admin = isAdmin;
        m.updated_at = now;
        addAuditLogToState(state, actor, "member.set_admin", "member", memberId, before, {
          name: m.name,
          is_admin: isAdmin,
        });
      });
    } else {
      const admin = getSupabaseAdmin();
      const { error } = await admin
        .from("members")
        .update({ is_admin: isAdmin, updated_at: now })
        .eq("id", memberId);
      if (error) throw new Error(error.message);
      await insertSupabaseAuditLog(
        actor,
        "member.set_admin",
        "member",
        memberId,
        { is_admin: target.is_admin },
        { name: target.name, is_admin: isAdmin }
      );
    }
  }

  // ===========================================================================
  // Requests, Attachments & Atomic Approval / Rejection / Cancel
  // ===========================================================================
  async createRequest(
    actor: ActorContext,
    input: {
      request_type: RequestType;
      occurred_date: string;
      amount: number;
      category_id?: string | null;
      fund_id?: string | null;
      target_months?: string[];
      include_entrance_fee?: boolean;
      preferred_refund_method?: RefundMethod | null;
      bank_account_info?: string | null;
      counterparty?: string;
      description?: string;
      resubmit_from_id?: string;
    },
    files: Array<{ fileName: string; mimeType: string; buffer: Buffer }>
  ): Promise<AccountingRequest> {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error("金額は1円以上で入力してください");
    }
    const db = await this.getFullSnapshot();
    const applicant = db.members.find((m) => m.id === actor.id);
    if (!applicant) throw new Error("申請者が見つかりません");

    const fy = getFiscalYearFromDate(input.occurred_date);
    const fyObj = db.fiscal_years.find((y) => y.year === fy);
    if (!fyObj) {
      throw new Error(`${fy}年度が登録されていません。会計に確認してください。`);
    }
    if (fyObj.status === "closed" || !fyObj.accepting_requests) {
      throw new Error(`${fy}年度は現在申請を受け付けていません。`);
    }

    const amourFund = db.funds.find((f) => f.code === "amour") ?? db.funds[0];
    const fundId =
      input.request_type === "dues_payment" || input.request_type === "entrance_fee"
        ? amourFund.id
        : input.fund_id || amourFund.id;

    let categoryId = input.category_id ?? null;
    let expectedAmount: number | null = null;
    const targetMonths = (input.target_months ?? []).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
    let includeEntranceFee = false;
    let entranceFeeAmount = 0;

    if (input.request_type === "dues_payment") {
      includeEntranceFee = Boolean(input.include_entrance_fee);
      if (targetMonths.length === 0 && !includeEntranceFee) {
        throw new Error("団費の対象月を1つ以上選択してください");
      }
      const duesCat = db.categories.find((c) => c.system_key === "dues" && c.fund_id === fundId);
      categoryId = duesCat?.id ?? categoryId;
      const memberPeriods = db.member_periods.filter((p) => p.member_id === actor.id);
      const feeMap = new Map(db.fee_plans.map((fp) => [fp.fiscal_year, fp]));
      const paidByMonth = getPaidAmountByMonth(db.dues_payments, actor.id);

      // すでに完済済みの月が含まれていないかチェック（一部納入月は追加充当できるため許可）
      const alreadyFullyPaid = targetMonths.filter((m) => {
        const expected = calculateExpectedMonthDues(applicant, memberPeriods, feeMap, m);
        const paid = paidByMonth.get(m) ?? 0;
        return expected.applicable && expected.amount > 0 && paid >= expected.amount;
      });
      if (alreadyFullyPaid.length > 0) {
        throw new Error(`対象月（${alreadyFullyPaid.join(", ")}）はすでに納入済みです`);
      }

      const monthRemainingTotal = targetMonths.reduce((sum, m) => {
        const expected = calculateExpectedMonthDues(applicant, memberPeriods, feeMap, m);
        const paid = paidByMonth.get(m) ?? 0;
        return sum + (expected.applicable ? Math.max(0, expected.amount - paid) : 0);
      }, 0);

      if (includeEntranceFee) {
        const alreadyEntPaid = db.dues_payments.some(
          (dp) => !dp.cancelled_at && dp.is_entrance_fee && dp.member_id === actor.id
        );
        if (alreadyEntPaid) {
          throw new Error("入団費はすでに納入済みです");
        }
        if (applicant.dues_exempt || applicant.entrance_fee_exempt) {
          throw new Error("入団費は免除対象に設定されているため同時申請は不要です");
        }
        const plan = db.fee_plans.find((fp) => fp.fiscal_year === fy);
        entranceFeeAmount = plan?.entrance_fee ?? DEFAULT_FEE_PLAN.entrance_fee;
      }

      expectedAmount = monthRemainingTotal + entranceFeeAmount;
    } else if (input.request_type === "entrance_fee") {
      const entCat = db.categories.find((c) => c.system_key === "entrance_fee" && c.fund_id === fundId);
      categoryId = entCat?.id ?? categoryId;
      const plan = db.fee_plans.find((fp) => fp.fiscal_year === fy);
      expectedAmount = plan?.entrance_fee ?? DEFAULT_FEE_PLAN.entrance_fee;
      const alreadyPaid = db.dues_payments.some(
        (dp) => !dp.cancelled_at && dp.is_entrance_fee && dp.member_id === actor.id
      );
      if (alreadyPaid) {
        throw new Error("入団費はすでに納入済みです");
      }
    } else if (input.request_type === "transport_fee") {
      if (!categoryId) {
        const transportCat = db.categories.find(
          (c) => c.fund_id === fundId && c.type === "expense" && c.name === "運搬代" && c.is_active
        );
        categoryId = transportCat?.id ?? null;
      }
      if (!categoryId) {
        throw new Error("カテゴリ「運搬代」が見つかりません");
      }
    } else if (!categoryId) {
      throw new Error("カテゴリを選択してください");
    }

    const isRefundableType =
      input.request_type === "reimbursement" || input.request_type === "transport_fee";
    const preferredRefundMethod: RefundMethod | null = isRefundableType
      ? input.preferred_refund_method === "bank_transfer" || input.preferred_refund_method === "cash"
        ? input.preferred_refund_method
        : "cash"
      : null;
    const submittedBankInfo = input.bank_account_info?.trim() || null;
    const effectiveBankInfo =
      isRefundableType && preferredRefundMethod === "bank_transfer"
        ? submittedBankInfo || applicant.bank_account_info || null
        : null;

    const now = new Date().toISOString();
    const requestId = crypto.randomUUID();
    const newRequest: AccountingRequest = {
      id: requestId,
      request_type: input.request_type,
      applicant_id: actor.id,
      occurred_date: input.occurred_date,
      fiscal_year: fy,
      amount: Math.round(input.amount),
      expected_amount: expectedAmount,
      category_id: categoryId,
      fund_id: fundId,
      target_months: targetMonths,
      include_entrance_fee: includeEntranceFee,
      entrance_fee_amount: entranceFeeAmount,
      preferred_refund_method: preferredRefundMethod,
      bank_account_info: effectiveBankInfo,
      counterparty: (input.counterparty ?? "").trim() || applicant.name,
      description: (input.description ?? "").trim(),
      status: "pending",
      approver_id: null,
      approved_at: null,
      approver_comment: null,
      bank_verified: false,
      is_self_approval: false,
      created_at: now,
      updated_at: now,
    };

    const newAttachments: Attachment[] = [];
    for (const file of files) {
      if (this.mode === "local") {
        const key = saveLocalUpload(file.fileName, file.buffer);
        newAttachments.push({
          id: crypto.randomUUID(),
          request_id: requestId,
          storage_path: key,
          file_name: file.fileName,
          mime_type: file.mimeType,
          file_size: file.buffer.length,
          created_at: now,
        });
      } else {
        const admin = getSupabaseAdmin();
        const storagePath = `${actor.id}/${requestId}/${Date.now()}-${file.fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const { error: upErr } = await admin.storage
          .from("receipts")
          .upload(storagePath, file.buffer, { contentType: file.mimeType });
        if (upErr) throw new Error(`領収書アップロード失敗: ${upErr.message}`);
        newAttachments.push({
          id: crypto.randomUUID(),
          request_id: requestId,
          storage_path: storagePath,
          file_name: file.fileName,
          mime_type: file.mimeType,
          file_size: file.buffer.length,
          created_at: now,
        });
      }
    }

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        state.requests.unshift(newRequest);
        state.attachments.push(...newAttachments);
        // 振込口座情報が入力された場合は団員アカウントにも紐付けて保存
        if (submittedBankInfo && isRefundableType && preferredRefundMethod === "bank_transfer") {
          const m = state.members.find((x) => x.id === actor.id);
          if (m) {
            m.bank_account_info = submittedBankInfo;
            m.updated_at = now;
          }
        }
        addAuditLogToState(state, actor, "request.create", "request", requestId, null, {
          request_type: newRequest.request_type,
          amount: newRequest.amount,
          occurred_date: newRequest.occurred_date,
          target_months: newRequest.target_months,
          include_entrance_fee: newRequest.include_entrance_fee,
          preferred_refund_method: newRequest.preferred_refund_method,
          resubmit_from_id: input.resubmit_from_id ?? null,
        });
      });
    } else {
      const admin = getSupabaseAdmin();
      const { error: reqErr } = await admin.from("requests").insert(newRequest);
      if (reqErr) throw new Error(reqErr.message);
      if (newAttachments.length > 0) {
        const { error: attErr } = await admin.from("attachments").insert(newAttachments);
        if (attErr) throw new Error(attErr.message);
      }
      if (submittedBankInfo && isRefundableType && preferredRefundMethod === "bank_transfer") {
        await admin
          .from("members")
          .update({ bank_account_info: submittedBankInfo, updated_at: now })
          .eq("id", actor.id);
      }
      await insertSupabaseAuditLog(actor, "request.create", "request", requestId, null, {
        request_type: newRequest.request_type,
        amount: newRequest.amount,
        occurred_date: newRequest.occurred_date,
        include_entrance_fee: newRequest.include_entrance_fee,
        preferred_refund_method: newRequest.preferred_refund_method,
      });
    }

    return newRequest;
  }

  async approveRequest(
    actor: ActorContext,
    requestId: string,
    input: {
      bank_verified: boolean;
      amount?: number;
      occurred_date?: string;
      category_id?: string;
      fund_id?: string;
      comment?: string;
    }
  ): Promise<{ transactionId: string; isSelfApproval: boolean }> {
    if (!input.bank_verified) {
      throw new Error("口座アプリで入出金を確認し、「口座確認済み」にチェックを入れてください");
    }

    if (this.mode === "supabase") {
      const db = await this.getFullSnapshot();
      const req = db.requests.find((r) => r.id === requestId);
      if (!req) throw new Error("申請が見つかりません");

      const finalAmount = input.amount !== undefined ? Math.round(input.amount) : req.amount;
      let duesAllocations: Array<{ month: string; fiscal_year: number; amount: number }> | null = null;
      let entranceAmount: number | null = null;

      if (req.request_type === "dues_payment") {
        const applicant = db.members.find((m) => m.id === req.applicant_id);
        const entPortion = req.include_entrance_fee
          ? Math.min(finalAmount, Math.max(0, req.entrance_fee_amount ?? 0))
          : 0;
        const duesPortion = Math.max(0, finalAmount - entPortion);
        entranceAmount = entPortion;

        if (duesPortion > 0 && applicant) {
          const memberPeriods = db.member_periods.filter((p) => p.member_id === req.applicant_id);
          const feeMap = new Map(db.fee_plans.map((fp) => [fp.fiscal_year, fp]));
          const allocated = allocateDuesWaterfall({
            member: applicant,
            periods: memberPeriods,
            feePlansByYear: feeMap,
            existingPayments: db.dues_payments,
            targetMonths: req.target_months,
            paymentAmount: duesPortion,
          });
          duesAllocations = allocated.map((a) => ({
            month: a.month,
            fiscal_year: a.fiscal_year,
            amount: a.amount,
          }));
        }
      }

      const admin = getSupabaseAdmin();
      const { data, error } = await admin.rpc("approve_request", {
        p_request_id: requestId,
        p_actor_id: actor.id,
        p_bank_verified: input.bank_verified,
        p_override_amount: input.amount ?? null,
        p_override_date: input.occurred_date ?? null,
        p_override_category_id: input.category_id ?? null,
        p_override_fund_id: input.fund_id ?? null,
        p_comment: input.comment ?? null,
        p_dues_allocations: duesAllocations,
        p_entrance_amount: entranceAmount,
      });
      if (error) throw new Error(error.message);
      return {
        transactionId: data.transaction_id,
        isSelfApproval: Boolean(data.is_self_approval),
      };
    }

    // Local atomic transaction
    return mutateLocalDb((db) => {
      const req = db.requests.find((r) => r.id === requestId);
      if (!req) throw new Error("申請が見つかりません");
      if (req.status !== "pending") {
        throw new Error(`この申請はすでに処理済みです（状態: ${req.status}）`);
      }

      const finalAmount = input.amount !== undefined ? Math.round(input.amount) : req.amount;
      const finalDate = input.occurred_date || req.occurred_date;
      const finalFundId = input.fund_id || req.fund_id;
      let finalCategoryId = input.category_id || req.category_id;

      if (finalAmount <= 0) throw new Error("金額は1円以上である必要があります");
      const finalFy = getFiscalYearFromDate(finalDate);
      const finalMonth = getMonthFromDate(finalDate);

      const fyObj = db.fiscal_years.find((y) => y.year === finalFy);
      if (!fyObj) throw new Error(`${finalFy}年度の設定が存在しません`);
      if (fyObj.status === "closed") throw new Error(`${finalFy}年度は締め済みのため記帳できません`);

      let txType: TransactionType = "expense";
      let refundStatus: RefundStatus = "not_needed";
      let txRefundMethod: RefundMethod | null = null;

      if (req.request_type === "dues_payment") {
        txType = "income";
        refundStatus = "not_needed";
        if (!finalCategoryId) {
          finalCategoryId =
            db.categories.find((c) => c.system_key === "dues" && c.fund_id === finalFundId)?.id ?? null;
        }
      } else if (req.request_type === "entrance_fee") {
        txType = "income";
        refundStatus = "not_needed";
        if (!finalCategoryId) {
          finalCategoryId =
            db.categories.find((c) => c.system_key === "entrance_fee" && c.fund_id === finalFundId)?.id ??
            null;
        }
      } else if (req.request_type === "other_income") {
        txType = "income";
        refundStatus = "not_needed";
      } else if (req.request_type === "reimbursement") {
        txType = "expense";
        refundStatus = "unrefunded";
        txRefundMethod = req.preferred_refund_method ?? null;
      } else if (req.request_type === "transport_fee") {
        txType = "expense";
        refundStatus = "unrefunded";
        txRefundMethod = req.preferred_refund_method ?? null;
        if (!finalCategoryId) {
          finalCategoryId =
            db.categories.find((c) => c.name === "運搬代" && c.fund_id === finalFundId)?.id ?? null;
        }
      } else if (req.request_type === "direct_payment") {
        txType = "expense";
        refundStatus = "direct_payment";
      }

      if (!finalCategoryId) throw new Error("カテゴリが指定されていません");

      // Duplicate check for entrance fee BEFORE mutating anything
      const hasCombinedEntrance =
        req.request_type === "dues_payment" && Boolean(req.include_entrance_fee) && (req.entrance_fee_amount ?? 0) > 0;
      if (req.request_type === "entrance_fee" || hasCombinedEntrance) {
        const dup = db.dues_payments.some(
          (dp) => !dp.cancelled_at && dp.is_entrance_fee && dp.member_id === req.applicant_id
        );
        if (dup) {
          throw new Error("この団員の入団費はすでに納入済みです");
        }
      }

      const now = new Date().toISOString();
      const isSelfApproval = actor.id === req.applicant_id;
      const beforeData = {
        amount: req.amount,
        occurred_date: req.occurred_date,
        category_id: req.category_id,
        fund_id: req.fund_id,
        status: req.status,
      };

      let txId = crypto.randomUUID();

      if (req.request_type === "dues_payment") {
        const entrancePortion = hasCombinedEntrance
          ? Math.min(finalAmount, Math.max(0, req.entrance_fee_amount ?? 0))
          : 0;
        const duesPortion = finalAmount - entrancePortion;

        // 1. 入団金分の取引（入団金カテゴリ）を分けて記帳
        if (entrancePortion > 0) {
          const entCatId = db.categories.find(
            (c) => c.system_key === "entrance_fee" && c.fund_id === finalFundId
          )?.id;
          if (!entCatId) throw new Error("入団金カテゴリが見つかりません");
          const entTxId = crypto.randomUUID();
          db.transactions.unshift({
            id: entTxId,
            fiscal_year: finalFy,
            transaction_date: finalDate,
            month: finalMonth,
            type: "income",
            category_id: entCatId,
            fund_id: finalFundId,
            counterparty: req.counterparty,
            member_id: req.applicant_id,
            amount: entrancePortion,
            refund_status: "not_needed",
            refund_date: null,
            refund_method: null,
            bank_verified: true,
            memo: req.description
              ? `入団費（団費と同時申請） / ${req.description}`
              : "入団費（団費と同時申請）",
            request_id: req.id,
            created_by: actor.id,
            cancelled_at: null,
            cancelled_by: null,
            cancel_reason: null,
            created_at: now,
            updated_at: now,
          });
          db.dues_payments.push({
            id: crypto.randomUUID(),
            member_id: req.applicant_id,
            fiscal_year: finalFy,
            target_month: null,
            is_entrance_fee: true,
            amount: entrancePortion,
            paid_date: finalDate,
            transaction_id: entTxId,
            cancelled_at: null,
            created_at: now,
          });
          txId = entTxId;
        }

        // 2. 団費分の取引（団費カテゴリ）＋部分納入／繰越充当明細を記帳
        if (duesPortion > 0) {
          txId = crypto.randomUUID();
          db.transactions.unshift({
            id: txId,
            fiscal_year: finalFy,
            transaction_date: finalDate,
            month: finalMonth,
            type: "income",
            category_id: finalCategoryId,
            fund_id: finalFundId,
            counterparty: req.counterparty,
            member_id: req.applicant_id,
            amount: duesPortion,
            refund_status: "not_needed",
            refund_date: null,
            refund_method: null,
            bank_verified: true,
            memo: req.description,
            request_id: req.id,
            created_by: actor.id,
            cancelled_at: null,
            cancelled_by: null,
            cancel_reason: null,
            created_at: now,
            updated_at: now,
          });

          const applicant = db.members.find((m) => m.id === req.applicant_id);
          const memberPeriods = db.member_periods.filter((p) => p.member_id === req.applicant_id);
          const feeMap = new Map(db.fee_plans.map((fp) => [fp.fiscal_year, fp]));
          const allocations = applicant
            ? allocateDuesWaterfall({
                member: applicant,
                periods: memberPeriods,
                feePlansByYear: feeMap,
                existingPayments: db.dues_payments,
                targetMonths: req.target_months,
                paymentAmount: duesPortion,
              })
            : [];

          for (const alloc of allocations) {
            if (!db.fiscal_years.some((fy) => fy.year === alloc.fiscal_year)) {
              db.fiscal_years.push({
                year: alloc.fiscal_year,
                start_date: `${alloc.fiscal_year}-04-01`,
                end_date: `${alloc.fiscal_year + 1}-03-31`,
                status: "open",
                accepting_requests: false,
                closed_at: null,
                closed_by: null,
                created_at: now,
              });
            }
            if (!db.fee_plans.some((fp) => fp.fiscal_year === alloc.fiscal_year)) {
              const prevPlan = [...db.fee_plans]
                .filter((fp) => fp.fiscal_year < alloc.fiscal_year)
                .sort((a, b) => b.fiscal_year - a.fiscal_year)[0];
              db.fee_plans.push({
                fiscal_year: alloc.fiscal_year,
                adult_fee: prevPlan?.adult_fee ?? DEFAULT_FEE_PLAN.adult_fee,
                university_fee: prevPlan?.university_fee ?? DEFAULT_FEE_PLAN.university_fee,
                high_school_fee: prevPlan?.high_school_fee ?? DEFAULT_FEE_PLAN.high_school_fee,
                adult_rental_fee: prevPlan?.adult_rental_fee ?? DEFAULT_FEE_PLAN.adult_rental_fee,
                university_rental_fee: prevPlan?.university_rental_fee ?? DEFAULT_FEE_PLAN.university_rental_fee,
                high_school_rental_fee: prevPlan?.high_school_rental_fee ?? DEFAULT_FEE_PLAN.high_school_rental_fee,
                leave_fee: prevPlan?.leave_fee ?? DEFAULT_FEE_PLAN.leave_fee,
                entrance_fee: prevPlan?.entrance_fee ?? DEFAULT_FEE_PLAN.entrance_fee,
                updated_at: now,
              });
            }
            db.dues_payments.push({
              id: crypto.randomUUID(),
              member_id: req.applicant_id,
              fiscal_year: alloc.fiscal_year,
              target_month: alloc.month,
              is_entrance_fee: false,
              amount: alloc.amount,
              paid_date: finalDate,
              transaction_id: txId,
              cancelled_at: null,
              created_at: now,
            });
          }
        }
      } else {
        const tx: Transaction = {
          id: txId,
          fiscal_year: finalFy,
          transaction_date: finalDate,
          month: finalMonth,
          type: txType,
          category_id: finalCategoryId,
          fund_id: finalFundId,
          counterparty: req.counterparty,
          member_id: req.applicant_id,
          amount: finalAmount,
          refund_status: refundStatus,
          refund_date: null,
          refund_method: txRefundMethod,
          bank_verified: true,
          memo: req.description,
          request_id: req.id,
          created_by: actor.id,
          cancelled_at: null,
          cancelled_by: null,
          cancel_reason: null,
          created_at: now,
          updated_at: now,
        };
        db.transactions.unshift(tx);

        if (req.request_type === "entrance_fee") {
          db.dues_payments.push({
            id: crypto.randomUUID(),
            member_id: req.applicant_id,
            fiscal_year: finalFy,
            target_month: null,
            is_entrance_fee: true,
            amount: finalAmount,
            paid_date: finalDate,
            transaction_id: txId,
            cancelled_at: null,
            created_at: now,
          });
        }
      }

      // Update request
      req.amount = finalAmount;
      req.occurred_date = finalDate;
      req.fiscal_year = finalFy;
      req.category_id = finalCategoryId;
      req.fund_id = finalFundId;
      req.status = "approved";
      req.approver_id = actor.id;
      req.approved_at = now;
      req.approver_comment = input.comment ?? null;
      req.bank_verified = true;
      req.is_self_approval = isSelfApproval;
      req.updated_at = now;

      addAuditLogToState(
        db,
        actor,
        "request.approve",
        "request",
        req.id,
        beforeData,
        {
          amount: finalAmount,
          occurred_date: finalDate,
          category_id: finalCategoryId,
          fund_id: finalFundId,
          status: "approved",
          transaction_id: txId,
          bank_verified: true,
        },
        isSelfApproval
      );

      return { transactionId: txId, isSelfApproval };
    });
  }

  async rejectRequest(actor: ActorContext, requestId: string, reason: string): Promise<void> {
    if (!reason.trim()) {
      throw new Error("差戻し理由を入力してください");
    }
    const now = new Date().toISOString();
    if (this.mode === "local") {
      mutateLocalDb((db) => {
        const req = db.requests.find((r) => r.id === requestId);
        if (!req) throw new Error("申請が見つかりません");
        if (req.status !== "pending") throw new Error("承認待ちの申請のみ差戻しできます");
        req.status = "rejected";
        req.approver_id = actor.id;
        req.approver_comment = reason.trim();
        req.updated_at = now;
        addAuditLogToState(
          db,
          actor,
          "request.reject",
          "request",
          requestId,
          { status: "pending" },
          { status: "rejected", reason: reason.trim() },
          actor.id === req.applicant_id
        );
      });
    } else {
      const admin = getSupabaseAdmin();
      const { data: req } = await admin.from("requests").select("*").eq("id", requestId).single();
      if (!req || req.status !== "pending") throw new Error("承認待ちの申請のみ差戻しできます");
      const { error } = await admin
        .from("requests")
        .update({
          status: "rejected",
          approver_id: actor.id,
          approver_comment: reason.trim(),
          updated_at: now,
        })
        .eq("id", requestId);
      if (error) throw new Error(error.message);
      await insertSupabaseAuditLog(
        actor,
        "request.reject",
        "request",
        requestId,
        { status: "pending" },
        { status: "rejected", reason: reason.trim() },
        actor.id === req.applicant_id
      );
    }
  }

  async cancelApproval(actor: ActorContext, requestId: string, reason: string): Promise<void> {
    if (this.mode === "supabase") {
      const admin = getSupabaseAdmin();
      const { error } = await admin.rpc("cancel_request_approval", {
        p_request_id: requestId,
        p_actor_id: actor.id,
        p_reason: reason.trim(),
      });
      if (error) throw new Error(error.message);
      return;
    }

    const now = new Date().toISOString();
    mutateLocalDb((db) => {
      const req = db.requests.find((r) => r.id === requestId);
      if (!req || req.status !== "approved") {
        throw new Error("承認済みの申請のみ取り消しできます");
      }
      const linkedTxIds = new Set<string>();
      for (const tx of db.transactions) {
        if (tx.request_id === requestId && !tx.cancelled_at) {
          tx.cancelled_at = now;
          tx.cancelled_by = actor.id;
          tx.cancel_reason = reason.trim() || "承認取り消し";
          tx.updated_at = now;
          linkedTxIds.add(tx.id);
        }
      }
      for (const dp of db.dues_payments) {
        if (linkedTxIds.has(dp.transaction_id) && !dp.cancelled_at) {
          dp.cancelled_at = now;
        }
      }
      req.status = "cancelled";
      req.approver_comment = reason.trim() || req.approver_comment;
      req.updated_at = now;

      addAuditLogToState(
        db,
        actor,
        "request.cancel_approval",
        "request",
        requestId,
        { status: "approved" },
        { status: "cancelled", reason: reason.trim(), invalidated_transactions: Array.from(linkedTxIds) },
        actor.id === req.applicant_id
      );
    });
  }

  async getSignedAttachmentUrl(attachment: Attachment): Promise<string> {
    if (this.mode === "local") {
      return createSignedAttachmentUrl(attachment.id, 300);
    }
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.storage
      .from("receipts")
      .createSignedUrl(attachment.storage_path, 300);
    if (error || !data) throw new Error(error?.message || "署名付きURLの生成に失敗しました");
    return data.signedUrl;
  }

  // ===========================================================================
  // Transactions & Refunds
  // ===========================================================================
  async createManualTransaction(
    actor: ActorContext,
    input: {
      transaction_date: string;
      type: TransactionType;
      category_id: string;
      fund_id: string;
      counterparty: string;
      member_id?: string | null;
      amount: number;
      refund_status?: RefundStatus;
      bank_verified?: boolean;
      memo?: string;
    }
  ): Promise<Transaction> {
    const db = await this.getFullSnapshot();
    const fy = getFiscalYearFromDate(input.transaction_date);
    const month = getMonthFromDate(input.transaction_date);
    const fyObj = db.fiscal_years.find((y) => y.year === fy);
    if (!fyObj) throw new Error(`${fy}年度が登録されていません`);
    if (fyObj.status === "closed") throw new Error(`${fy}年度は締め済みのため登録できません`);

    const now = new Date().toISOString();
    const tx: Transaction = {
      id: crypto.randomUUID(),
      fiscal_year: fy,
      transaction_date: input.transaction_date,
      month,
      type: input.type,
      category_id: input.category_id,
      fund_id: input.fund_id,
      counterparty: input.counterparty.trim(),
      member_id: input.member_id ?? null,
      amount: Math.round(input.amount),
      refund_status:
        input.type === "income" ? "not_needed" : input.refund_status || "direct_payment",
      refund_date: null,
      refund_method: null,
      bank_verified: Boolean(input.bank_verified),
      memo: (input.memo ?? "").trim(),
      request_id: null,
      created_by: actor.id,
      cancelled_at: null,
      cancelled_by: null,
      cancel_reason: null,
      created_at: now,
      updated_at: now,
    };

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        state.transactions.unshift(tx);
        addAuditLogToState(state, actor, "transaction.create", "transaction", tx.id, null, {
          date: tx.transaction_date,
          type: tx.type,
          amount: tx.amount,
          category_id: tx.category_id,
          fund_id: tx.fund_id,
          counterparty: tx.counterparty,
        });
      });
    } else {
      const admin = getSupabaseAdmin();
      const { error } = await admin.from("transactions").insert(tx);
      if (error) throw new Error(error.message);
      await insertSupabaseAuditLog(actor, "transaction.create", "transaction", tx.id, null, {
        date: tx.transaction_date,
        type: tx.type,
        amount: tx.amount,
      });
    }
    return tx;
  }

  async updateTransaction(
    actor: ActorContext,
    txId: string,
    patch: {
      transaction_date?: string;
      category_id?: string;
      fund_id?: string;
      counterparty?: string;
      amount?: number;
      refund_status?: RefundStatus;
      refund_date?: string | null;
      refund_method?: RefundMethod | null;
      bank_verified?: boolean;
      memo?: string;
      cancel?: boolean;
      cancel_reason?: string;
    }
  ): Promise<Transaction> {
    const db = await this.getFullSnapshot();
    const existing = db.transactions.find((t) => t.id === txId);
    if (!existing) throw new Error("取引が見つかりません");
    const fyObj = db.fiscal_years.find((y) => y.year === existing.fiscal_year);
    if (fyObj?.status === "closed") throw new Error("締め済み年度の取引は変更できません");

    const now = new Date().toISOString();
    const nextDate = patch.transaction_date || existing.transaction_date;
    const nextFy = getFiscalYearFromDate(nextDate);
    const nextMonth = getMonthFromDate(nextDate);

    const updated: Transaction = {
      ...existing,
      transaction_date: nextDate,
      fiscal_year: nextFy,
      month: nextMonth,
      category_id: patch.category_id ?? existing.category_id,
      fund_id: patch.fund_id ?? existing.fund_id,
      counterparty: patch.counterparty !== undefined ? patch.counterparty.trim() : existing.counterparty,
      amount: patch.amount !== undefined ? Math.round(patch.amount) : existing.amount,
      refund_status: patch.refund_status ?? existing.refund_status,
      refund_date: patch.refund_date !== undefined ? patch.refund_date : existing.refund_date,
      refund_method: patch.refund_method !== undefined ? patch.refund_method : existing.refund_method,
      bank_verified: patch.bank_verified !== undefined ? patch.bank_verified : existing.bank_verified,
      memo: patch.memo !== undefined ? patch.memo.trim() : existing.memo,
      cancelled_at: patch.cancel ? now : existing.cancelled_at,
      cancelled_by: patch.cancel ? actor.id : existing.cancelled_by,
      cancel_reason: patch.cancel ? (patch.cancel_reason || "手動取消") : existing.cancel_reason,
      updated_at: now,
    };

    const action = patch.cancel
      ? "transaction.cancel"
      : patch.refund_status && patch.refund_status !== existing.refund_status
        ? "refund.update"
        : "transaction.update";

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        const idx = state.transactions.findIndex((t) => t.id === txId);
        if (idx >= 0) state.transactions[idx] = updated;
        if (patch.cancel) {
          for (const dp of state.dues_payments) {
            if (dp.transaction_id === txId && !dp.cancelled_at) {
              dp.cancelled_at = now;
            }
          }
        }
        addAuditLogToState(
          state,
          actor,
          action,
          "transaction",
          txId,
          { amount: existing.amount, refund_status: existing.refund_status, category_id: existing.category_id },
          {
            amount: updated.amount,
            refund_status: updated.refund_status,
            refund_date: updated.refund_date,
            refund_method: updated.refund_method,
            cancelled_at: updated.cancelled_at,
          }
        );
      });
    } else {
      const admin = getSupabaseAdmin();
      const { error } = await admin.from("transactions").update(updated).eq("id", txId);
      if (error) throw new Error(error.message);
      if (patch.cancel) {
        await admin.from("dues_payments").update({ cancelled_at: now }).eq("transaction_id", txId);
      }
      await insertSupabaseAuditLog(
        actor,
        action,
        "transaction",
        txId,
        { amount: existing.amount, refund_status: existing.refund_status },
        { amount: updated.amount, refund_status: updated.refund_status, cancelled_at: updated.cancelled_at }
      );
    }
    return updated;
  }

  // ===========================================================================
  // Masters: Fiscal Years, Funds, Carryovers, Fee Plans, Categories, Budgets, Report Notes
  // ===========================================================================
  async upsertFiscalYear(
    actor: ActorContext,
    input: { year: number; accepting_requests?: boolean }
  ): Promise<FiscalYear> {
    const now = new Date().toISOString();
    const startDate = `${input.year}-04-01`;
    const endDate = `${input.year + 1}-03-31`;
    const db = await this.getFullSnapshot();
    const existing = db.fiscal_years.find((y) => y.year === input.year);
    const fy: FiscalYear = existing
      ? {
          ...existing,
          accepting_requests: input.accepting_requests ?? existing.accepting_requests,
        }
      : {
          year: input.year,
          start_date: startDate,
          end_date: endDate,
          status: "open",
          accepting_requests: input.accepting_requests ?? true,
          closed_at: null,
          closed_by: null,
          created_at: now,
        };

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        const idx = state.fiscal_years.findIndex((y) => y.year === input.year);
        if (idx >= 0) {
          state.fiscal_years[idx] = fy;
        } else {
          state.fiscal_years.push(fy);
          if (!state.fee_plans.some((fp) => fp.fiscal_year === input.year)) {
            state.fee_plans.push({
              fiscal_year: input.year,
              adult_fee: 3000,
              university_fee: 2500,
              high_school_fee: 1500,
              adult_rental_fee: 3500,
              university_rental_fee: 3000,
              high_school_rental_fee: 2000,
              leave_fee: 500,
              entrance_fee: 1000,
              updated_at: now,
            });
          }
        }
        addAuditLogToState(state, actor, "fiscal_year.upsert", "fiscal_year", String(input.year), existing ? { accepting_requests: existing.accepting_requests } : null, {
          year: fy.year,
          accepting_requests: fy.accepting_requests,
        });
      });
    } else {
      const admin = getSupabaseAdmin();
      await admin.from("fiscal_years").upsert(fy, { onConflict: "year" });
      await admin
        .from("fee_plans")
        .upsert({ fiscal_year: input.year }, { onConflict: "fiscal_year", ignoreDuplicates: true });
      await insertSupabaseAuditLog(actor, "fiscal_year.upsert", "fiscal_year", String(input.year), null, {
        year: fy.year,
        accepting_requests: fy.accepting_requests,
      });
    }
    return fy;
  }

  async closeFiscalYear(actor: ActorContext, year: number): Promise<void> {
    const db = await this.getFullSnapshot();
    const fy = db.fiscal_years.find((y) => y.year === year);
    if (!fy) throw new Error(`${year}年度が見つかりません`);
    if (fy.status === "closed") throw new Error(`${year}年度はすでに締め済みです`);

    const pendingInYear = db.requests.filter((r) => r.fiscal_year === year && r.status === "pending");
    if (pendingInYear.length > 0) {
      throw new Error(`${year}年度に承認待ちの申請が${pendingInYear.length}件残っています。先に処理してください。`);
    }

    const balances = computeFundBalancesForYear({
      fiscalYear: year,
      funds: db.funds,
      carryovers: db.fund_carryovers,
      transactions: db.transactions,
    });

    const nextYear = year + 1;
    const now = new Date().toISOString();

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        const target = state.fiscal_years.find((y) => y.year === year);
        if (!target) return;
        target.status = "closed";
        target.accepting_requests = false;
        target.closed_at = now;
        target.closed_by = actor.id;

        if (!state.fiscal_years.some((y) => y.year === nextYear)) {
          state.fiscal_years.push({
            year: nextYear,
            start_date: `${nextYear}-04-01`,
            end_date: `${nextYear + 1}-03-31`,
            status: "open",
            accepting_requests: true,
            closed_at: null,
            closed_by: null,
            created_at: now,
          });
        }
        for (const fb of balances.funds) {
          const fund = state.funds.find((f) => f.id === fb.fundId);
          if (!fund?.has_carryover) continue;
          const existingCo = state.fund_carryovers.find(
            (c) => c.fiscal_year === nextYear && c.fund_id === fb.fundId
          );
          if (existingCo) {
            existingCo.amount = fb.balance;
            existingCo.source = "auto_carryover";
            existingCo.updated_at = now;
          } else {
            state.fund_carryovers.push({
              fiscal_year: nextYear,
              fund_id: fb.fundId,
              amount: fb.balance,
              source: "auto_carryover",
              updated_at: now,
            });
          }
        }
        addAuditLogToState(
          state,
          actor,
          "fiscal_year.close",
          "fiscal_year",
          String(year),
          { status: "open" },
          { status: "closed", carryovers_to_next_year: balances.funds.map((f) => ({ name: f.name, balance: f.balance })) }
        );
      });
    } else {
      const admin = getSupabaseAdmin();
      await admin
        .from("fiscal_years")
        .update({ status: "closed", accepting_requests: false, closed_at: now, closed_by: actor.id })
        .eq("year", year);
      await admin.from("fiscal_years").upsert(
        {
          year: nextYear,
          start_date: `${nextYear}-04-01`,
          end_date: `${nextYear + 1}-03-31`,
          status: "open",
          accepting_requests: true,
        },
        { onConflict: "year", ignoreDuplicates: true }
      );
      for (const fb of balances.funds) {
        const fund = db.funds.find((f) => f.id === fb.fundId);
        if (!fund?.has_carryover) continue;
        await admin.from("fund_carryovers").upsert(
          {
            fiscal_year: nextYear,
            fund_id: fb.fundId,
            amount: fb.balance,
            source: "auto_carryover",
            updated_at: now,
          },
          { onConflict: "fiscal_year,fund_id" }
        );
      }
      await insertSupabaseAuditLog(
        actor,
        "fiscal_year.close",
        "fiscal_year",
        String(year),
        { status: "open" },
        { status: "closed" }
      );
    }
  }

  async reopenFiscalYear(actor: ActorContext, year: number): Promise<void> {
    if (!actor.is_admin) {
      throw new Error("年度の締めの解除は「管理者」ステータスを持つ担当者のみ実行できます");
    }
    if (this.mode === "local") {
      mutateLocalDb((state) => {
        const fy = state.fiscal_years.find((y) => y.year === year);
        if (!fy) throw new Error(`${year}年度が見つかりません`);
        fy.status = "open";
        fy.closed_at = null;
        fy.closed_by = null;
        addAuditLogToState(state, actor, "fiscal_year.reopen", "fiscal_year", String(year), { status: "closed" }, { status: "open" });
      });
    } else {
      const admin = getSupabaseAdmin();
      await admin
        .from("fiscal_years")
        .update({ status: "open", closed_at: null, closed_by: null })
        .eq("year", year);
      await insertSupabaseAuditLog(actor, "fiscal_year.reopen", "fiscal_year", String(year), { status: "closed" }, { status: "open" });
    }
  }

  async upsertFeePlan(actor: ActorContext, plan: Omit<FeePlan, "updated_at">): Promise<void> {
    const now = new Date().toISOString();
    const record: FeePlan = { ...plan, updated_at: now };
    if (this.mode === "local") {
      mutateLocalDb((state) => {
        const idx = state.fee_plans.findIndex((f) => f.fiscal_year === plan.fiscal_year);
        const before = idx >= 0 ? { ...state.fee_plans[idx] } : null;
        if (idx >= 0) state.fee_plans[idx] = record;
        else state.fee_plans.push(record);
        addAuditLogToState(state, actor, "fee_plan.upsert", "fee_plan", String(plan.fiscal_year), before, record as unknown as Record<string, unknown>);
      });
    } else {
      const admin = getSupabaseAdmin();
      await admin.from("fee_plans").upsert(record, { onConflict: "fiscal_year" });
      await insertSupabaseAuditLog(actor, "fee_plan.upsert", "fee_plan", String(plan.fiscal_year), null, record as unknown as Record<string, unknown>);
    }
  }

  async upsertFund(
    actor: ActorContext,
    input: Partial<Fund> & { name: string; code: string }
  ): Promise<Fund> {
    const now = new Date().toISOString();
    const fund: Fund = {
      id: input.id || crypto.randomUUID(),
      code: input.code.trim().toLowerCase(),
      name: input.name.trim(),
      report_title_template: input.report_title_template || `{year}年度 ${input.name.trim()} 会計報告書`,
      carryover_text_template:
        input.carryover_text_template || "差引残高 {amount} 円は、{next_year}年度に繰越いたします。",
      has_carryover: input.has_carryover ?? false,
      signature_config: input.signature_config ?? {
        treasurerLabel: "会計",
        auditorTitle: "監査の結果、間違いのないことを報告いたします。",
        auditorLabels: ["会計補佐", "会計補佐"],
      },
      is_active: input.is_active ?? true,
      sort_order: input.sort_order ?? 10,
      created_at: input.created_at || now,
    };

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        const idx = state.funds.findIndex((f) => f.id === fund.id);
        if (idx >= 0) state.funds[idx] = fund;
        else state.funds.push(fund);
        addAuditLogToState(state, actor, "fund.upsert", "fund", fund.id, null, {
          name: fund.name,
          code: fund.code,
          has_carryover: fund.has_carryover,
        });
      });
    } else {
      const admin = getSupabaseAdmin();
      await admin.from("funds").upsert(fund, { onConflict: "id" });
      await insertSupabaseAuditLog(actor, "fund.upsert", "fund", fund.id, null, { name: fund.name });
    }
    return fund;
  }

  async setFundCarryover(actor: ActorContext, fiscalYear: number, fundId: string, amount: number): Promise<void> {
    const now = new Date().toISOString();
    const record: FundCarryover = {
      fiscal_year: fiscalYear,
      fund_id: fundId,
      amount: Math.round(amount),
      source: "manual",
      updated_at: now,
    };
    if (this.mode === "local") {
      mutateLocalDb((state) => {
        const idx = state.fund_carryovers.findIndex(
          (c) => c.fiscal_year === fiscalYear && c.fund_id === fundId
        );
        const before = idx >= 0 ? { amount: state.fund_carryovers[idx].amount } : null;
        if (idx >= 0) state.fund_carryovers[idx] = record;
        else state.fund_carryovers.push(record);
        addAuditLogToState(state, actor, "carryover.update", "fund_carryover", `${fiscalYear}:${fundId}`, before, {
          amount: record.amount,
        });
      });
    } else {
      const admin = getSupabaseAdmin();
      await admin.from("fund_carryovers").upsert(record, { onConflict: "fiscal_year,fund_id" });
      await insertSupabaseAuditLog(actor, "carryover.update", "fund_carryover", `${fiscalYear}:${fundId}`, null, {
        amount: record.amount,
      });
    }
  }

  async upsertCategory(
    actor: ActorContext,
    input: Partial<Category> & { fund_id: string; type: TransactionType; name: string }
  ): Promise<Category> {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new Error("カテゴリ名を入力してください");
    }
    const db = await this.getFullSnapshot();
    const existing = input.id ? db.categories.find((c) => c.id === input.id) : undefined;
    const now = new Date().toISOString();
    const cat: Category = {
      id: existing?.id || input.id || crypto.randomUUID(),
      fund_id: existing?.fund_id ?? input.fund_id,
      type: existing?.type ?? input.type,
      name: trimmedName,
      parent_id: input.parent_id !== undefined ? input.parent_id || null : (existing?.parent_id ?? null),
      system_key: existing ? existing.system_key : (input.system_key ?? null),
      sort_order: input.sort_order ?? existing?.sort_order ?? 100,
      is_active: input.is_active ?? existing?.is_active ?? true,
      created_at: existing?.created_at || input.created_at || now,
    };
    const beforeData = existing
      ? { name: existing.name, sort_order: existing.sort_order, is_active: existing.is_active }
      : null;
    const afterData = { name: cat.name, type: cat.type, sort_order: cat.sort_order, is_active: cat.is_active };

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        const idx = state.categories.findIndex((c) => c.id === cat.id);
        if (idx >= 0) state.categories[idx] = { ...state.categories[idx], ...cat };
        else state.categories.push(cat);
        addAuditLogToState(state, actor, "category.upsert", "category", cat.id, beforeData, afterData);
      });
    } else {
      const admin = getSupabaseAdmin();
      const { error } = await admin.from("categories").upsert(cat, { onConflict: "id" });
      if (error) throw new Error(error.message);
      await insertSupabaseAuditLog(actor, "category.upsert", "category", cat.id, beforeData, afterData);
    }
    return cat;
  }

  async deleteCategory(actor: ActorContext, categoryId: string): Promise<void> {
    const db = await this.getFullSnapshot();
    const target = db.categories.find((c) => c.id === categoryId);
    if (!target) throw new Error("カテゴリが見つかりません");

    if (target.system_key) {
      throw new Error(
        "このカテゴリはシステムの基本計算（団費・入団金・繰越金等）に使用されるため削除できません。名前の変更や無効化をご利用ください。"
      );
    }
    if (db.categories.some((c) => c.parent_id === categoryId)) {
      throw new Error("このカテゴリには小項目が紐づいているため削除できません。先に小項目を削除してください。");
    }
    if (db.transactions.some((t) => t.category_id === categoryId)) {
      throw new Error(
        "このカテゴリは既存の取引で使用されているため削除できません。今後使用しない場合は『無効』に切り替えてください。"
      );
    }
    if (db.requests.some((r) => r.category_id === categoryId)) {
      throw new Error(
        "このカテゴリは既存の申請で使用されているため削除できません。今後使用しない場合は『無効』に切り替えてください。"
      );
    }

    const beforeData = {
      name: target.name,
      type: target.type,
      fund_id: target.fund_id,
      parent_id: target.parent_id,
    };

    if (this.mode === "local") {
      mutateLocalDb((state) => {
        state.categories = state.categories.filter((c) => c.id !== categoryId);
        state.budgets = state.budgets.filter((b) => b.category_id !== categoryId);
        state.report_notes = state.report_notes.filter((n) => n.category_id !== categoryId);
        addAuditLogToState(state, actor, "category.delete", "category", categoryId, beforeData, null);
      });
    } else {
      const admin = getSupabaseAdmin();
      const { error } = await admin.from("categories").delete().eq("id", categoryId);
      if (error) throw new Error(error.message);
      await insertSupabaseAuditLog(actor, "category.delete", "category", categoryId, beforeData, null);
    }
  }

  async upsertBudgets(
    actor: ActorContext,
    fiscalYear: number,
    entries: Array<{ category_id: string; amount: number }>
  ): Promise<void> {
    const now = new Date().toISOString();
    if (this.mode === "local") {
      mutateLocalDb((state) => {
        for (const item of entries) {
          const existing = state.budgets.find(
            (b) => b.fiscal_year === fiscalYear && b.category_id === item.category_id
          );
          if (existing) {
            existing.amount = Math.round(item.amount);
            existing.updated_at = now;
          } else {
            state.budgets.push({
              id: crypto.randomUUID(),
              fiscal_year: fiscalYear,
              category_id: item.category_id,
              amount: Math.round(item.amount),
              updated_at: now,
            });
          }
        }
        addAuditLogToState(state, actor, "budgets.update", "budgets", String(fiscalYear), null, {
          fiscal_year: fiscalYear,
          count: entries.length,
        });
      });
    } else {
      const admin = getSupabaseAdmin();
      const rows = entries.map((e) => ({
        fiscal_year: fiscalYear,
        category_id: e.category_id,
        amount: Math.round(e.amount),
        updated_at: now,
      }));
      await admin.from("budgets").upsert(rows, { onConflict: "fiscal_year,category_id" });
      await insertSupabaseAuditLog(actor, "budgets.update", "budgets", String(fiscalYear), null, {
        count: entries.length,
      });
    }
  }

  async upsertReportNotes(
    actor: ActorContext,
    fiscalYear: number,
    fundId: string,
    notes: Array<{ category_id: string; note: string }>
  ): Promise<void> {
    const now = new Date().toISOString();
    if (this.mode === "local") {
      mutateLocalDb((state) => {
        for (const item of notes) {
          const existing = state.report_notes.find(
            (n) =>
              n.fiscal_year === fiscalYear &&
              n.fund_id === fundId &&
              n.category_id === item.category_id
          );
          if (existing) {
            existing.note = item.note;
            existing.updated_by = actor.id;
            existing.updated_at = now;
          } else {
            state.report_notes.push({
              id: crypto.randomUUID(),
              fiscal_year: fiscalYear,
              fund_id: fundId,
              category_id: item.category_id,
              note: item.note,
              updated_by: actor.id,
              updated_at: now,
            });
          }
        }
        addAuditLogToState(state, actor, "report_notes.update", "report_notes", `${fiscalYear}:${fundId}`, null, {
          count: notes.length,
        });
      });
    } else {
      const admin = getSupabaseAdmin();
      const rows = notes.map((n) => ({
        fiscal_year: fiscalYear,
        fund_id: fundId,
        category_id: n.category_id,
        note: n.note,
        updated_by: actor.id,
        updated_at: now,
      }));
      await admin.from("report_notes").upsert(rows, { onConflict: "fiscal_year,fund_id,category_id" });
    }
  }

  // ===========================================================================
  // System Admin Settings & Backup/Restore
  // ===========================================================================
  async updateSystemSettings(actor: ActorContext, patch: Partial<SystemSettings>): Promise<SystemSettings> {
    if (!actor.is_admin) {
      throw new Error("システム設定の変更は管理者のみ行えます");
    }
    const now = new Date().toISOString();
    if (this.mode === "local") {
      return mutateLocalDb((state) => {
        const before = { ...state.system_settings };
        state.system_settings = {
          maintenance_mode: patch.maintenance_mode ?? state.system_settings.maintenance_mode,
          email_notifications: patch.email_notifications ?? state.system_settings.email_notifications,
          handover_checklist: patch.handover_checklist ?? state.system_settings.handover_checklist,
        };
        addAuditLogToState(
          state,
          actor,
          "system_settings.update",
          "system_settings",
          "global",
          before as unknown as Record<string, unknown>,
          state.system_settings as unknown as Record<string, unknown>
        );
        return state.system_settings;
      });
    } else {
      const admin = getSupabaseAdmin();
      const entries = Object.entries(patch).map(([key, value]) => ({
        key,
        value,
        updated_by: actor.id,
        updated_at: now,
      }));
      await admin.from("system_settings").upsert(entries, { onConflict: "key" });
      const snap = await this.getFullSnapshot();
      await insertSupabaseAuditLog(actor, "system_settings.update", "system_settings", "global", null, patch as Record<string, unknown>);
      return snap.system_settings;
    }
  }

  async restoreBackup(actor: ActorContext, backup: DatabaseState): Promise<void> {
    if (!actor.is_admin) {
      throw new Error("バックアップの復元は管理者のみ行えます");
    }
    if (!Array.isArray(backup.members) || !Array.isArray(backup.transactions) || !Array.isArray(backup.funds)) {
      throw new Error("バックアップJSONの形式が不正です");
    }
    validateMinimumAuthorities(backup.members);
    if (this.mode === "local") {
      addAuditLogToState(backup, actor, "system.restore_backup", "system", "full", null, {
        members: backup.members.length,
        transactions: backup.transactions.length,
      });
      writeLocalDb(backup);
    } else {
      throw new Error("Supabase環境でのデータ復元はSupabase管理画面のPoint-in-Time RecoveryまたはSQLインポートをご利用ください");
    }
  }

  async getDuesMatrix(fiscalYear: number) {
    const db = await this.getFullSnapshot();
    return buildDuesMatrixForYear(
      fiscalYear,
      db.members,
      db.member_periods,
      db.fee_plans,
      db.dues_payments,
      db.requests
    );
  }
}

function computePreviousMonth(yyyyMm: string): string {
  const [yStr, mStr] = yyyyMm.split("-");
  let y = Number(yStr);
  let m = Number(mStr) - 1;
  if (m === 0) {
    m = 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, "0")}`;
}

const repoInstance = new DataRepository();
export function getDataStore(): DataRepository {
  return repoInstance;
}
