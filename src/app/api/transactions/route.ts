import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import type { RefundStatus, TransactionType } from "@/lib/types";

export async function GET(req: Request) {
  try {
    const session = await requireSession();
    const { searchParams } = new URL(req.url);
    const mineOnly = searchParams.get("mine") === "1";

    if (!mineOnly && !session.permissions.view_transactions && !session.permissions.manage_transactions) {
      return NextResponse.json({ error: "取引一覧を閲覧する権限がありません" }, { status: 403 });
    }

    const fyParam = searchParams.get("fiscalYear");
    const fundParam = searchParams.get("fundId");
    const typeParam = searchParams.get("type");
    const refundParam = searchParams.get("refundStatus");
    const includeCancelled = searchParams.get("includeCancelled") === "1";

    const store = getDataStore();
    const db = await store.getFullSnapshot();

    let txs = db.transactions;
    if (mineOnly) {
      txs = txs.filter((t) => t.member_id === session.member.id && !t.cancelled_at);
    } else if (!includeCancelled) {
      txs = txs.filter((t) => !t.cancelled_at);
    }

    if (fyParam && fyParam !== "all") {
      txs = txs.filter((t) => t.fiscal_year === Number(fyParam));
    }
    if (fundParam && fundParam !== "all") {
      txs = txs.filter((t) => t.fund_id === fundParam);
    }
    if (typeParam && typeParam !== "all") {
      txs = txs.filter((t) => t.type === typeParam);
    }
    if (refundParam && refundParam !== "all") {
      if (refundParam === "pending_refund") {
        txs = txs.filter((t) => t.refund_status === "unrefunded" || t.refund_status === "in_progress");
      } else {
        txs = txs.filter((t) => t.refund_status === refundParam);
      }
    }

    const catMap = new Map(db.categories.map((c) => [c.id, c]));
    const fundMap = new Map(db.funds.map((f) => [f.id, f.name]));
    const memberMap = new Map(db.members.map((m) => [m.id, m]));
    const requestMap = new Map(db.requests.map((r) => [r.id, r]));

    const enriched = txs
      .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date))
      .map((t) => {
        const cat = catMap.get(t.category_id);
        const parent = cat?.parent_id ? catMap.get(cat.parent_id) : null;
        const member = t.member_id ? memberMap.get(t.member_id) ?? null : null;
        const linkedReq = t.request_id ? requestMap.get(t.request_id) ?? null : null;
        return {
          ...t,
          category_name: parent ? `${parent.name} / ${cat?.name ?? ""}` : cat?.name ?? "-",
          fund_name: fundMap.get(t.fund_id) ?? "-",
          member_name: member?.name ?? null,
          preferred_refund_method: linkedReq?.preferred_refund_method ?? t.refund_method ?? null,
          applicant_bank_account_info: member?.bank_account_info ?? linkedReq?.bank_account_info ?? null,
        };
      });

    return NextResponse.json({
      transactions: enriched,
      categories: db.categories.filter((c) => c.is_active).sort((a, b) => a.sort_order - b.sort_order),
      funds: db.funds.filter((f) => f.is_active).sort((a, b) => a.sort_order - b.sort_order),
      fiscalYears: db.fiscal_years.sort((a, b) => b.year - a.year),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireSession();
    if (!session.permissions.manage_transactions && !session.permissions.manage_past_years) {
      return NextResponse.json({ error: "取引を登録する権限がありません" }, { status: 403 });
    }
    const body = (await req.json()) as {
      transaction_date: string;
      type: TransactionType;
      category_id: string;
      fund_id: string;
      counterparty: string;
      member_id?: string | null;
      amount: number;
      refund_status?: RefundStatus;
      bank_verified?: boolean;
      memo?: string;
    };

    const store = getDataStore();
    const created = await store.createManualTransaction(
      {
        id: session.member.id,
        name: session.member.name,
        role: session.member.role,
        is_admin: session.member.is_admin,
      },
      body
    );

    return NextResponse.json({ transaction: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
