import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession, stripSensitiveMember } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import type { MemberCategory, MemberPeriodStatus, Role } from "@/lib/types";

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession({ permission: "manage_members" });
    const { id } = await context.params;
    const body = (await req.json()) as {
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
    };

    const store = getDataStore();
    const updated = await store.updateMember(
      {
        id: session.member.id,
        name: session.member.name,
        role: session.member.role,
        is_admin: session.member.is_admin,
      },
      id,
      body
    );
    return NextResponse.json({ member: stripSensitiveMember(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession({ permission: "manage_members" });
    const { id } = await context.params;
    const body = (await req.json()) as {
      action: "reissue_password" | "add_period" | "update_period" | "delete_period";
      new_password?: string | null;
      period_id?: string;
      start_month?: string;
      end_month?: string | null;
      status?: MemberPeriodStatus;
      category?: MemberCategory;
    };

    const actor = {
      id: session.member.id,
      name: session.member.name,
      role: session.member.role,
      is_admin: session.member.is_admin,
    };
    const store = getDataStore();

    if (body.action === "reissue_password") {
      const result = await store.reissuePassword(actor, id, body.new_password);
      return NextResponse.json(result);
    }

    if (body.action === "add_period") {
      if (!body.start_month || !body.status || !body.category) {
        return NextResponse.json({ error: "開始月・状態・区分を指定してください" }, { status: 400 });
      }
      const { period, autoResumedPeriod } = await store.addMemberPeriod(actor, id, {
        start_month: body.start_month,
        end_month: body.end_month ?? null,
        status: body.status,
        category: body.category,
      });
      return NextResponse.json({ period, autoResumedPeriod });
    }

    if (body.action === "update_period") {
      if (!body.period_id || !body.start_month || !body.status || !body.category) {
        return NextResponse.json({ error: "更新対象の期間ID・開始月・状態・区分を指定してください" }, { status: 400 });
      }
      const { period, autoResumedPeriod } = await store.updateMemberPeriod(actor, id, body.period_id, {
        start_month: body.start_month,
        end_month: body.end_month ?? null,
        status: body.status,
        category: body.category,
      });
      return NextResponse.json({ period, autoResumedPeriod });
    }

    if (body.action === "delete_period") {
      if (!body.period_id) {
        return NextResponse.json({ error: "削除対象の期間IDを指定してください" }, { status: 400 });
      }
      await store.deleteMemberPeriod(actor, id, body.period_id);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "不明なアクションです" }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}
