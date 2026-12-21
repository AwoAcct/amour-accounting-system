import { NextResponse } from "next/server";
import { AuthError } from "./auth/session";

export function handleApiError(err: unknown) {
  if (err instanceof AuthError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  const message = err instanceof Error ? err.message : "予期しないエラーが発生しました";
  return NextResponse.json({ error: message }, { status: 400 });
}
