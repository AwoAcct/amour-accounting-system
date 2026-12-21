import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import type { MemberCategory, MemberPeriodStatus } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const session = await requireSession({ permission: "manage_members" });
    const body = (await req.json()) as {
      effective_month: string;
      updates: Array<{ member_id: string; category: MemberCategory; status: MemberPeriodStatus }>;
    };
    if (!body.effective_month || !Array.isArray(body.updates) || body.updates.length === 0) {
      return NextResponse.json({ error: "適用月と更新対象を指定してください" }, { status: 400 });
    }
    const store = getDataStore();
    const count = await store.bulkUpdateCategories(
      {
        id: session.member.id,
        name: session.member.name,
        role: session.member.role,
        is_admin: session.member.is_admin,
      },
      body.effective_month,
      body.updates
    );
    return NextResponse.json({ ok: true, count });
  } catch (err) {
    return handleApiError(err);
  }
}
