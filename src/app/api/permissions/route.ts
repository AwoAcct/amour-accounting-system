import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession, stripSensitiveMember } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import { buildFullPermissionMatrix } from "@/lib/domain/permissions";
import type { Operation, Role } from "@/lib/types";

export async function GET() {
  try {
    await requireSession({ requireKaikei: true });
    const store = getDataStore();
    const db = await store.getFullSnapshot();
    return NextResponse.json({
      matrix: buildFullPermissionMatrix(db.role_permissions),
      members: db.members.filter((m) => m.status === "active").map(stripSensitiveMember),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requireSession({ requireKaikei: true });
    const body = (await req.json()) as {
      updates: Array<{ role: Role; operation: Operation; allowed: boolean }>;
    };
    const store = getDataStore();
    await store.updateRolePermissions(
      {
        id: session.member.id,
        name: session.member.name,
        role: session.member.role,
        is_admin: session.member.is_admin,
      },
      body.updates || []
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const session = await requireSession({ requireKaikei: true });
    const body = (await req.json()) as { member_id: string; is_admin: boolean };
    const store = getDataStore();
    await store.setMemberAdminStatus(
      {
        id: session.member.id,
        name: session.member.name,
        role: session.member.role,
        is_admin: session.member.is_admin,
      },
      body.member_id,
      Boolean(body.is_admin)
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
