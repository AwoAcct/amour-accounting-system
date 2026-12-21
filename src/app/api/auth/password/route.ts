import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";

export async function POST(req: Request) {
  try {
    const session = await requireSession({ allowDuringMaintenance: true });
    const body = (await req.json()) as { currentPassword?: string; newPassword?: string };
    if (!body.currentPassword || !body.newPassword) {
      return NextResponse.json({ error: "現在のパスワードと新しいパスワードを入力してください" }, { status: 400 });
    }
    const store = getDataStore();
    await store.changeOwnPassword(session.member.id, body.currentPassword, body.newPassword);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
