import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession({ permission: "approve_requests" });
    const { id } = await context.params;
    const body = (await req.json()) as { reason?: string };

    const store = getDataStore();
    await store.cancelApproval(
      {
        id: session.member.id,
        name: session.member.name,
        role: session.member.role,
        is_admin: session.member.is_admin,
      },
      id,
      body.reason || ""
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
