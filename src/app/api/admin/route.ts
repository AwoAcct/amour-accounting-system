import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import type { DatabaseState } from "@/lib/db/seed";
import { sendTestEmail } from "@/lib/email";
import type { SystemSettings } from "@/lib/types";

export async function GET() {
  try {
    const session = await requireSession({ allowDuringMaintenance: true });
    if (!session.member.is_admin && !session.permissions.view_audit_logs) {
      return NextResponse.json({ error: "システム管理・操作履歴を閲覧する権限がありません" }, { status: 403 });
    }
    const store = getDataStore();
    const db = await store.getFullSnapshot();
    return NextResponse.json({
      isAdmin: session.member.is_admin,
      storageMode: store.mode,
      auditLogs: db.audit_logs.slice(0, 300),
      settings: db.system_settings,
      fiscalYears: db.fiscal_years.sort((a, b) => b.year - a.year),
      approverEmails: db.members
        .filter((m) => m.status === "active" && (m.role === "会計" || m.role === "会計補佐"))
        .map((m) => ({
          id: m.id,
          name: m.name,
          role: m.role,
          notification_email: m.notification_email ?? null,
        })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requireSession({ requireAdmin: true, allowDuringMaintenance: true });
    const body = (await req.json()) as Partial<SystemSettings>;
    const store = getDataStore();
    const settings = await store.updateSystemSettings(
      {
        id: session.member.id,
        name: session.member.name,
        role: session.member.role,
        is_admin: session.member.is_admin,
      },
      body
    );
    return NextResponse.json({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireSession({ requireAdmin: true, allowDuringMaintenance: true });
    const body = (await req.json()) as {
      action: "test_email" | "restore_backup";
      to?: string;
      backup?: DatabaseState;
    };
    const store = getDataStore();
    const db = await store.getFullSnapshot();

    if (body.action === "test_email") {
      if (!body.to || !body.to.includes("@")) {
        return NextResponse.json({ error: "送信先メールアドレスを入力してください" }, { status: 400 });
      }
      const res = await sendTestEmail(body.to, db.system_settings.email_notifications.from);
      return NextResponse.json(res);
    }

    if (body.action === "restore_backup") {
      if (!body.backup) {
        return NextResponse.json({ error: "バックアップデータが空です" }, { status: 400 });
      }
      await store.restoreBackup(
        {
          id: session.member.id,
          name: session.member.name,
          role: session.member.role,
          is_admin: session.member.is_admin,
        },
        body.backup
      );
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "不明なアクションです" }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}
