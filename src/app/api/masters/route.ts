import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import type { Category, FeePlan, Fund } from "@/lib/types";

export async function GET() {
  try {
    const session = await requireSession();
    if (!session.permissions.manage_masters && !session.permissions.manage_past_years && !session.member.is_admin) {
      return NextResponse.json({ error: "マスタ管理を閲覧する権限がありません" }, { status: 403 });
    }
    const store = getDataStore();
    const db = await store.getFullSnapshot();
    return NextResponse.json({
      fiscalYears: db.fiscal_years.sort((a, b) => b.year - a.year),
      funds: db.funds.sort((a, b) => a.sort_order - b.sort_order),
      carryovers: db.fund_carryovers,
      feePlans: db.fee_plans.sort((a, b) => b.fiscal_year - a.fiscal_year),
      categories: db.categories.sort((a, b) => a.sort_order - b.sort_order),
      budgets: db.budgets,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireSession();
    const body = (await req.json()) as { action: string; [key: string]: unknown };
    const actor = {
      id: session.member.id,
      name: session.member.name,
      role: session.member.role,
      is_admin: session.member.is_admin,
    };
    const store = getDataStore();

    if (body.action === "reopen_fiscal_year") {
      if (!session.member.is_admin) {
        return NextResponse.json({ error: "年度締めの解除は管理者のみ実行できます" }, { status: 403 });
      }
      await store.reopenFiscalYear(actor, Number(body.year));
      return NextResponse.json({ ok: true });
    }

    if (body.action === "toggle_accepting") {
      if (!session.permissions.manage_masters && !session.permissions.manage_past_years) {
        return NextResponse.json({ error: "申請受付の開閉権限がありません" }, { status: 403 });
      }
      const fy = await store.upsertFiscalYear(actor, {
        year: Number(body.year),
        accepting_requests: Boolean(body.accepting_requests),
      });
      return NextResponse.json({ fiscalYear: fy });
    }

    if (!session.permissions.manage_masters) {
      return NextResponse.json({ error: "マスタを変更する権限がありません" }, { status: 403 });
    }

    switch (body.action) {
      case "upsert_fiscal_year": {
        const fy = await store.upsertFiscalYear(actor, {
          year: Number(body.year),
          accepting_requests: body.accepting_requests !== undefined ? Boolean(body.accepting_requests) : true,
        });
        return NextResponse.json({ fiscalYear: fy });
      }
      case "close_fiscal_year": {
        await store.closeFiscalYear(actor, Number(body.year));
        return NextResponse.json({ ok: true });
      }
      case "upsert_fee_plan": {
        await store.upsertFeePlan(actor, body.feePlan as Omit<FeePlan, "updated_at">);
        return NextResponse.json({ ok: true });
      }
      case "upsert_fund": {
        const fund = await store.upsertFund(actor, body.fund as Partial<Fund> & { name: string; code: string });
        return NextResponse.json({ fund });
      }
      case "set_carryover": {
        await store.setFundCarryover(actor, Number(body.fiscal_year), String(body.fund_id), Number(body.amount));
        return NextResponse.json({ ok: true });
      }
      case "upsert_category": {
        const cat = await store.upsertCategory(
          actor,
          body.category as Partial<Category> & { fund_id: string; type: "income" | "expense"; name: string }
        );
        return NextResponse.json({ category: cat });
      }
      case "delete_category": {
        await store.deleteCategory(actor, String(body.category_id));
        return NextResponse.json({ ok: true });
      }
      case "upsert_budgets": {
        await store.upsertBudgets(
          actor,
          Number(body.fiscal_year),
          body.entries as Array<{ category_id: string; amount: number }>
        );
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: "不明なアクションです" }, { status: 400 });
    }
  } catch (err) {
    return handleApiError(err);
  }
}
