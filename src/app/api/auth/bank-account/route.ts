import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";

export async function POST(req: Request) {
  try {
    const session = await requireSession({ allowDuringMaintenance: true });
    const body = (await req.json()) as { bank_account_info?: string | null };
    const store = getDataStore();
    await store.updateOwnBankAccountInfo(session.member.id, body.bank_account_info ?? null);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
