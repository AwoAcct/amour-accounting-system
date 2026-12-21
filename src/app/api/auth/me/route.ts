import { NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth/session";
import { getDataStore } from "@/lib/db/repository";

export async function GET() {
  const session = await getCurrentSession();
  const store = getDataStore();
  const db = await store.getFullSnapshot();
  if (!session) {
    return NextResponse.json(
      {
        authenticated: false,
        maintenance: db.system_settings.maintenance_mode,
        appEnv: process.env.NEXT_PUBLIC_APP_ENV || "development",
        storageMode: store.mode,
      },
      { status: 200 }
    );
  }

  const pendingCount = session.permissions.approve_requests
    ? db.requests.filter((r) => r.status === "pending").length
    : 0;
  const unrefundedCount = session.permissions.manage_transactions
    ? db.transactions.filter(
        (t) => !t.cancelled_at && (t.refund_status === "unrefunded" || t.refund_status === "in_progress")
      ).length
    : 0;

  return NextResponse.json({
    authenticated: true,
    session,
    maintenance: db.system_settings.maintenance_mode,
    appEnv: process.env.NEXT_PUBLIC_APP_ENV || "development",
    counts: {
      pendingRequests: pendingCount,
      unrefunded: unrefundedCount,
    },
    fiscalYears: db.fiscal_years.sort((a, b) => b.year - a.year),
    funds: db.funds.filter((f) => f.is_active).sort((a, b) => a.sort_order - b.sort_order),
  });
}
