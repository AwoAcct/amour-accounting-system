import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession, stripSensitiveMember } from "@/lib/auth/session";
import { compareMembersByPartAndTenure } from "@/lib/constants";
import { getDataStore } from "@/lib/db/repository";
import type { MemberCategory, Role } from "@/lib/types";

export async function GET() {
  try {
    const session = await requireSession();
    if (
      !session.permissions.manage_members &&
      !session.permissions.view_dues_matrix &&
      session.member.role !== "会計"
    ) {
      return NextResponse.json({ error: "団員名簿を閲覧する権限がありません" }, { status: 403 });
    }

    const store = getDataStore();
    const db = await store.getFullSnapshot();

    const periodsByMember = new Map<string, typeof db.member_periods>();
    for (const p of db.member_periods) {
      const list = periodsByMember.get(p.member_id) ?? [];
      list.push(p);
      periodsByMember.set(p.member_id, list);
    }

    const members = db.members
      .map((m) => ({
        ...stripSensitiveMember(m),
        periods: (periodsByMember.get(m.id) ?? []).sort(
          (a, b) => b.start_month.localeCompare(a.start_month) || b.created_at.localeCompare(a.created_at)
        ),
      }))
      .sort((a, b) => compareMembersByPartAndTenure(a, b, periodsByMember));

    return NextResponse.json({ members });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireSession({ permission: "manage_members" });
    const body = (await req.json()) as {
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
    };

    const store = getDataStore();
    const { member, initialPassword } = await store.createMember(
      {
        id: session.member.id,
        name: session.member.name,
        role: session.member.role,
        is_admin: session.member.is_admin,
      },
      body
    );

    return NextResponse.json(
      {
        member: stripSensitiveMember(member),
        initialPassword, // 4.6: 画面に一度だけ表示
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
