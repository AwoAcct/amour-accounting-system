import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { setSessionCookie, stripSensitiveMember } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      login_id?: string;
      password?: string;
      totp_code?: string;
    };
    if (!body.login_id || !body.password) {
      return NextResponse.json({ error: "ログインIDとパスワードを入力してください" }, { status: 400 });
    }
    const store = getDataStore();
    const res = await store.authenticate(body.login_id, body.password, body.totp_code);
    if (!res.ok) {
      return NextResponse.json(
        { error: res.error, requireTotp: Boolean(res.requireTotp) },
        { status: res.requireTotp ? 202 : 401 }
      );
    }

    // Check maintenance mode before issuing session for non-admins
    const db = await store.getFullSnapshot();
    if (db.system_settings.maintenance_mode.enabled && !res.member.is_admin) {
      return NextResponse.json(
        { error: db.system_settings.maintenance_mode.message || "現在メンテナンス中です" },
        { status: 503 }
      );
    }

    await setSessionCookie(res.member.id, true);
    return NextResponse.json({
      member: stripSensitiveMember(res.member),
      mustChangePassword: res.member.must_change_password,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
