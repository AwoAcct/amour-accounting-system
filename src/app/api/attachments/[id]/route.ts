import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { readLocalUpload, verifySignedAttachmentToken } from "@/lib/db/local-store";
import { getDataStore } from "@/lib/db/repository";

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { searchParams } = new URL(req.url);
    const exp = searchParams.get("exp") || "";
    const sig = searchParams.get("sig") || "";

    if (!verifySignedAttachmentToken(id, exp, sig)) {
      return NextResponse.json({ error: "期限切れまたは無効なURLです" }, { status: 403 });
    }

    const store = getDataStore();
    const db = await store.getFullSnapshot();
    const att = db.attachments.find((a) => a.id === id);
    if (!att) {
      return NextResponse.json({ error: "ファイルが見つかりません" }, { status: 404 });
    }

    const buf = readLocalUpload(att.storage_path);
    if (!buf) {
      return NextResponse.json({ error: "ファイル本体が見つかりません" }, { status: 404 });
    }

    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": att.mime_type || "application/octet-stream",
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(att.file_name)}`,
        "Cache-Control": "private, max-age=60",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
