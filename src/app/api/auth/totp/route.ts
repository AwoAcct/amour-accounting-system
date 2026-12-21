import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from "@/lib/security/totp";

export async function GET() {
  try {
    const session = await requireSession({ allowDuringMaintenance: true });
    const secret = generateTotpSecret();
    const otpauthUri = buildOtpAuthUri(session.member.login_id, secret);
    const qrDataUrl = await QRCode.toDataURL(otpauthUri);
    return NextResponse.json({ secret, otpauthUri, qrDataUrl });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireSession({ allowDuringMaintenance: true });
    const body = (await req.json()) as { secret?: string; code?: string };
    if (!body.secret || !body.code) {
      return NextResponse.json({ error: "シークレットと6桁コードを入力してください" }, { status: 400 });
    }
    if (!verifyTotpCode(body.secret, body.code)) {
      return NextResponse.json({ error: "認証コードが一致しません。時刻設定とコードを確認してください" }, { status: 400 });
    }
    const store = getDataStore();
    await store.saveTotpSetting(session.member.id, body.secret, true);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE() {
  try {
    const session = await requireSession({ allowDuringMaintenance: true });
    const store = getDataStore();
    await store.saveTotpSetting(session.member.id, null, false);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
