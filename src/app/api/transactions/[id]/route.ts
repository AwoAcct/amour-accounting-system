import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import type { RefundMethod, RefundStatus } from "@/lib/types";

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession({ permission: "manage_transactions" });
    const { id } = await context.params;
    const body = (await req.json()) as {
      transaction_date?: string;
      category_id?: string;
      fund_id?: string;
      counterparty?: string;
      amount?: number;
      refund_status?: RefundStatus;
      refund_date?: string | null;
      refund_method?: RefundMethod | null;
      bank_verified?: boolean;
      memo?: string;
      cancel?: boolean;
      cancel_reason?: string;
    };

    const store = getDataStore();
    const updated = await store.updateTransaction(
      {
        id: session.member.id,
        name: session.member.name,
        role: session.member.role,
        is_admin: session.member.is_admin,
      },
      id,
      body
    );

    return NextResponse.json({ transaction: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
