import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession({ permission: "approve_requests" });
    const { id } = await context.params;
    const body = (await req.json()) as {
      bank_verified?: boolean;
      amount?: number;
      occurred_date?: string;
      category_id?: string;
      fund_id?: string;
      comment?: string;
    };

    const store = getDataStore();
    const result = await store.approveRequest(
      {
        id: session.member.id,
        name: session.member.name,
        role: session.member.role,
        is_admin: session.member.is_admin,
      },
      id,
      {
        bank_verified: Boolean(body.bank_verified),
        amount: body.amount,
        occurred_date: body.occurred_date,
        category_id: body.category_id,
        fund_id: body.fund_id,
        comment: body.comment,
      }
    );

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}
