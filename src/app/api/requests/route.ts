import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { requireSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";
import { notifyApproversOfNewRequest } from "@/lib/email";
import { allocateDuesWaterfall, calculateExpectedMonthDues, getPaidAmountByMonth } from "@/lib/domain/dues";
import type { RefundMethod, RequestType } from "@/lib/types";

export async function GET(req: Request) {
  try {
    const session = await requireSession();
    const { searchParams } = new URL(req.url);
    const scope = searchParams.get("scope") || "mine";
    const statusFilter = searchParams.get("status");

    const store = getDataStore();
    const db = await store.getFullSnapshot();

    const canApprove = session.permissions.approve_requests;
    let items =
      scope === "all" && canApprove
        ? db.requests
        : db.requests.filter((r) => r.applicant_id === session.member.id);

    if (statusFilter && statusFilter !== "all") {
      items = items.filter((r) => r.status === statusFilter);
    }

    const memberMap = new Map(db.members.map((m) => [m.id, m]));
    const catMap = new Map(db.categories.map((c) => [c.id, c]));
    const fundMap = new Map(db.funds.map((f) => [f.id, f]));
    const feeMap = new Map(db.fee_plans.map((fp) => [fp.fiscal_year, fp]));

    const enriched = await Promise.all(
      items.map(async (r) => {
        const applicant = memberMap.get(r.applicant_id);
        const approver = r.approver_id ? memberMap.get(r.approver_id) : null;
        const cat = r.category_id ? catMap.get(r.category_id) : null;
        const parentCat = cat?.parent_id ? catMap.get(cat.parent_id) : null;
        const fund = fundMap.get(r.fund_id);
        const reqAtts = db.attachments.filter((a) => a.request_id === r.id);
        const attachmentsWithUrl = await Promise.all(
          reqAtts.map(async (att) => ({
            ...att,
            signed_url: await store.getSignedAttachmentUrl(att),
          }))
        );

        const applicantPeriods = db.member_periods.filter((p) => p.member_id === r.applicant_id);
        const paidByMonth = getPaidAmountByMonth(db.dues_payments, r.applicant_id);

        // 団費申請の場合、完済済み月との重複チェック警告と充当プレビューを付与
        const duplicatePaidMonths =
          r.request_type === "dues_payment" && applicant
            ? r.target_months.filter((m) => {
                const expected = calculateExpectedMonthDues(applicant, applicantPeriods, feeMap, m);
                const paid = paidByMonth.get(m) ?? 0;
                return expected.applicable && expected.amount > 0 && paid >= expected.amount;
              })
            : [];

        let duesAllocationPreview = null;
        if (r.request_type === "dues_payment" && r.status === "pending" && applicant) {
          const entPortion = r.include_entrance_fee
            ? Math.min(r.amount, Math.max(0, r.entrance_fee_amount ?? 0))
            : 0;
          const duesPortion = Math.max(0, r.amount - entPortion);
          duesAllocationPreview = {
            entranceAmount: entPortion,
            duesAmount: duesPortion,
            allocations:
              duesPortion > 0
                ? allocateDuesWaterfall({
                    member: applicant,
                    periods: applicantPeriods,
                    feePlansByYear: feeMap,
                    existingPayments: db.dues_payments,
                    targetMonths: r.target_months,
                    paymentAmount: duesPortion,
                  })
                : [],
          };
        }

        return {
          ...r,
          applicant_name: applicant?.name ?? "不明",
          applicant_part: applicant?.part ?? "",
          applicant_bank_account_info: applicant?.bank_account_info ?? r.bank_account_info ?? null,
          approver_name: approver?.name ?? null,
          category_name: parentCat ? `${parentCat.name} / ${cat?.name ?? ""}` : cat?.name ?? "-",
          fund_name: fund?.name ?? "-",
          attachments: attachmentsWithUrl,
          duplicate_paid_months: duplicatePaidMonths,
          dues_allocation_preview: duesAllocationPreview,
          amount_mismatch:
            r.expected_amount !== null &&
            r.expected_amount !== undefined &&
            r.amount !== r.expected_amount,
        };
      })
    );

    return NextResponse.json({
      requests: enriched,
      categories: db.categories.filter((c) => c.is_active).sort((a, b) => a.sort_order - b.sort_order),
      funds: db.funds.filter((f) => f.is_active).sort((a, b) => a.sort_order - b.sort_order),
      fiscalYears: db.fiscal_years.sort((a, b) => b.year - a.year),
      feePlans: db.fee_plans,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireSession();
    const contentType = req.headers.get("content-type") || "";
    const store = getDataStore();

    let payload: {
      request_type: RequestType;
      occurred_date: string;
      amount: number;
      category_id?: string | null;
      fund_id?: string | null;
      target_months?: string[];
      include_entrance_fee?: boolean;
      preferred_refund_method?: RefundMethod | null;
      bank_account_info?: string | null;
      counterparty?: string;
      description?: string;
      resubmit_from_id?: string;
    };
    const files: Array<{ fileName: string; mimeType: string; buffer: Buffer }> = [];

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const rawMonths = formData.get("target_months")?.toString() || "[]";
      let parsedMonths: string[] = [];
      try {
        parsedMonths = JSON.parse(rawMonths) as string[];
      } catch {
        parsedMonths = rawMonths ? rawMonths.split(",").filter(Boolean) : [];
      }
      const rawRefundMethod = formData.get("preferred_refund_method")?.toString() || "";
      payload = {
        request_type: formData.get("request_type")?.toString() as RequestType,
        occurred_date: formData.get("occurred_date")?.toString() || "",
        amount: Number(formData.get("amount")?.toString() || "0"),
        category_id: formData.get("category_id")?.toString() || null,
        fund_id: formData.get("fund_id")?.toString() || null,
        target_months: parsedMonths,
        include_entrance_fee: formData.get("include_entrance_fee")?.toString() === "true",
        preferred_refund_method:
          rawRefundMethod === "bank_transfer" || rawRefundMethod === "cash"
            ? rawRefundMethod
            : null,
        bank_account_info: formData.get("bank_account_info")?.toString() || null,
        counterparty: formData.get("counterparty")?.toString() || "",
        description: formData.get("description")?.toString() || "",
        resubmit_from_id: formData.get("resubmit_from_id")?.toString() || undefined,
      };
      const uploaded = formData.getAll("files");
      for (const item of uploaded) {
        if (item instanceof File && item.size > 0) {
          if (item.size > 10 * 1024 * 1024) {
            throw new Error("添付ファイルは10MB以内にしてください");
          }
          const arrayBuf = await item.arrayBuffer();
          files.push({
            fileName: item.name,
            mimeType: item.type || "application/octet-stream",
            buffer: Buffer.from(arrayBuf),
          });
        }
      }
    } else {
      payload = (await req.json()) as typeof payload;
    }

    const created = await store.createRequest(
      {
        id: session.member.id,
        name: session.member.name,
        role: session.member.role,
        is_admin: session.member.is_admin,
      },
      payload,
      files
    );

    // 5.2 新規申請時に会計・会計補佐全員へメール通知
    const db = await store.getFullSnapshot();
    const notification = await notifyApproversOfNewRequest({
      request: created,
      applicant: session.member,
      approvers: db.members,
      settings: db.system_settings.email_notifications,
    });

    return NextResponse.json({ request: created, notification }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
