import ExcelJS from "exceljs";
import { compareMembersByPartAndTenure, REFUND_METHOD_LABELS, REFUND_STATUS_LABELS } from "../constants";
import type { DatabaseState } from "../db/seed";
import { buildDuesMatrixForYear } from "../domain/dues";
import { buildIncomeExpenseSheet } from "../domain/financials";
import { FISCAL_MONTHS } from "../domain/fiscal";

export async function generateBackupExcelWorkbook(
  db: DatabaseState,
  fiscalYear: number
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Amour Wind Orchestra 会計システム";
  workbook.created = new Date();

  const headerStyle: Partial<ExcelJS.Style> = {
    font: { bold: true, color: { argb: "FF4A1D1F" }, size: 10 },
    fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFC6C1" } },
    alignment: { vertical: "middle", horizontal: "center" },
  };

  // 1. 会計区分ごとの収支表シート
  for (const fund of db.funds.filter((f) => f.is_active).sort((a, b) => a.sort_order - b.sort_order)) {
    const sheet = workbook.addWorksheet(`収支表_${fund.name}`);
    const data = buildIncomeExpenseSheet({
      fiscalYear,
      fundFilter: fund.id,
      funds: db.funds,
      carryovers: db.fund_carryovers,
      categories: db.categories,
      budgets: db.budgets,
      transactions: db.transactions,
    });

    const columns = [
      { header: "区分", key: "type", width: 8 },
      { header: "大項目", key: "major", width: 18 },
      { header: "小項目", key: "minor", width: 16 },
      { header: "予算額", key: "budget", width: 12 },
      ...FISCAL_MONTHS.map((m) => ({ header: `${m}月`, key: `m${m}`, width: 10 })),
      { header: "年間合計", key: "actual", width: 13 },
      { header: "差額", key: "variance", width: 12 },
      { header: "執行率(%)", key: "rate", width: 11 },
    ];
    sheet.columns = columns;
    sheet.getRow(1).eachCell((c) => Object.assign(c, { style: headerStyle }));

    const addRows = (rows: typeof data.incomeRows, typeLabel: string) => {
      for (const r of rows) {
        const rowObj: Record<string, string | number | null> = {
          type: typeLabel,
          major: r.majorName,
          minor: r.minorName ?? "",
          budget: r.budget,
          actual: r.actualTotal,
          variance: r.variance,
          rate: r.executionRate !== null ? r.executionRate : "-",
        };
        for (const m of FISCAL_MONTHS) {
          rowObj[`m${m}`] = r.monthly[m] ?? 0;
        }
        sheet.addRow(rowObj);
      }
    };

    addRows(data.incomeRows, "収入");
    const incTotal: Record<string, string | number> = {
      type: "合計",
      major: "収入合計",
      minor: "",
      budget: data.incomeBudgetTotal,
      actual: data.incomeActualTotal,
      variance: data.incomeVarianceTotal,
      rate: "-",
    };
    for (const m of FISCAL_MONTHS) incTotal[`m${m}`] = data.incomeMonthlyTotals[m] ?? 0;
    const incRow = sheet.addRow(incTotal);
    incRow.font = { bold: true };

    addRows(data.expenseRows, "支出");
    const expTotal: Record<string, string | number> = {
      type: "合計",
      major: "支出合計",
      minor: "",
      budget: data.expenseBudgetTotal,
      actual: data.expenseActualTotal,
      variance: data.expenseVarianceTotal,
      rate: "-",
    };
    for (const m of FISCAL_MONTHS) expTotal[`m${m}`] = data.expenseMonthlyTotals[m] ?? 0;
    const expRow = sheet.addRow(expTotal);
    expRow.font = { bold: true };

    const netRowObj: Record<string, string | number> = {
      type: "収支",
      major: "単月収支",
      minor: "",
      budget: "",
      actual: data.incomeActualTotal - data.carryoverTotal - data.expenseActualTotal,
      variance: "",
      rate: "",
    };
    const balRowObj: Record<string, string | number> = {
      type: "残高",
      major: "累積残高",
      minor: `繰越:${data.carryoverTotal}`,
      budget: "",
      actual: data.endingBalance,
      variance: "",
      rate: "",
    };
    for (const m of FISCAL_MONTHS) {
      netRowObj[`m${m}`] = data.monthlyNet[m] ?? 0;
      balRowObj[`m${m}`] = data.monthlyCumulativeBalance[m] ?? 0;
    }
    sheet.addRow(netRowObj).font = { bold: true };
    sheet.addRow(balRowObj).font = { bold: true };
  }

  // 2. 取引一覧シート
  const txSheet = workbook.addWorksheet("取引一覧");
  const catMap = new Map(db.categories.map((c) => [c.id, c]));
  const fundMap = new Map(db.funds.map((f) => [f.id, f.name]));
  txSheet.columns = [
    { header: "年度", key: "fy", width: 8 },
    { header: "日付", key: "date", width: 13 },
    { header: "会計区分", key: "fund", width: 10 },
    { header: "種別", key: "type", width: 8 },
    { header: "大項目", key: "major", width: 16 },
    { header: "小項目", key: "minor", width: 16 },
    { header: "関係者", key: "counterparty", width: 18 },
    { header: "金額", key: "amount", width: 12 },
    { header: "返金ステータス", key: "refund", width: 14 },
    { header: "返金日", key: "refundDate", width: 12 },
    { header: "返金方法", key: "refundMethod", width: 10 },
    { header: "口座確認", key: "verified", width: 10 },
    { header: "備考", key: "memo", width: 32 },
    { header: "状態", key: "state", width: 10 },
  ];
  txSheet.getRow(1).eachCell((c) => Object.assign(c, { style: headerStyle }));

  for (const tx of db.transactions.filter((t) => t.fiscal_year === fiscalYear)) {
    const cat = catMap.get(tx.category_id);
    const parent = cat?.parent_id ? catMap.get(cat.parent_id) : null;
    txSheet.addRow({
      fy: tx.fiscal_year,
      date: tx.transaction_date,
      fund: fundMap.get(tx.fund_id) ?? "",
      type: tx.type === "income" ? "収入" : "支出",
      major: parent ? parent.name : cat?.name ?? "",
      minor: parent ? cat?.name ?? "" : "",
      counterparty: tx.counterparty,
      amount: tx.amount,
      refund: REFUND_STATUS_LABELS[tx.refund_status],
      refundDate: tx.refund_date ?? "",
      refundMethod: tx.refund_method ? REFUND_METHOD_LABELS[tx.refund_method] : "",
      verified: tx.bank_verified ? "確認済" : "未確認",
      memo: tx.memo,
      state: tx.cancelled_at ? "取消済" : "有効",
    });
  }

  // 3. 団費集金名簿シート
  const duesSheet = workbook.addWorksheet("団費集金名簿");
  const matrix = buildDuesMatrixForYear(
    fiscalYear,
    db.members,
    db.member_periods,
    db.fee_plans,
    db.dues_payments,
    db.requests
  );
  duesSheet.columns = [
    { header: "氏名", key: "name", width: 14 },
    { header: "パート", key: "part", width: 15 },
    { header: "区分", key: "category", width: 14 },
    { header: "入団費", key: "entrance", width: 12 },
    ...FISCAL_MONTHS.map((m) => ({ header: `${m}月`, key: `m${m}`, width: 11 })),
    { header: "納入済計", key: "paid", width: 12 },
    { header: "未納計", key: "unpaid", width: 12 },
  ];
  duesSheet.getRow(1).eachCell((c) => Object.assign(c, { style: headerStyle }));
  for (const row of matrix) {
    const rec: Record<string, string | number> = {
      name: row.member.name,
      part: row.member.part,
      category: row.currentCategory ?? "-",
      entrance: row.entranceFee.exempt
        ? "免除"
        : row.entranceFee.applicableInYear
          ? row.entranceFee.paid
            ? `済(${row.entranceFee.paidAmount})`
            : row.entranceFee.pending
              ? `承認待(${row.entranceFee.expectedAmount})`
              : `未(${row.entranceFee.expectedAmount})`
          : "-",
      paid: row.totalPaid,
      unpaid: row.totalUnpaid,
    };
    row.months.forEach((cell, idx) => {
      const m = FISCAL_MONTHS[idx];
      rec[`m${m}`] =
        cell.state === "exempt"
          ? "免除"
          : cell.state === "not_applicable"
            ? "対象外"
            : cell.state === "paid"
              ? `済 ${cell.paidAmount}`
              : cell.state === "pending"
                ? `承認待 ${cell.expectedAmount}`
                : cell.state === "on_leave_paid"
                  ? `休済 ${cell.paidAmount}`
                  : cell.state === "on_leave_pending"
                    ? `休待 ${cell.expectedAmount}`
                    : cell.state === "on_leave_unpaid"
                      ? `休未 ${cell.expectedAmount}`
                      : `未 ${cell.expectedAmount}`;
    });
    duesSheet.addRow(rec);
  }

  // 4. 団員名簿シート（個人情報は最小限・パスワードハッシュ/口座番号なし）
  const memSheet = workbook.addWorksheet("団員名簿");
  memSheet.columns = [
    { header: "ログインID", key: "loginId", width: 14 },
    { header: "氏名", key: "name", width: 16 },
    { header: "パート", key: "part", width: 16 },
    { header: "役職", key: "role", width: 10 },
    { header: "管理者", key: "admin", width: 8 },
    { header: "入団日", key: "join", width: 12 },
    { header: "退団日", key: "leave", width: 12 },
    { header: "状態", key: "status", width: 10 },
  ];
  memSheet.getRow(1).eachCell((c) => Object.assign(c, { style: headerStyle }));
  const periodsByMember = new Map<string, typeof db.member_periods>();
  for (const p of db.member_periods) {
    const list = periodsByMember.get(p.member_id) ?? [];
    list.push(p);
    periodsByMember.set(p.member_id, list);
  }
  const sortedMembers = [...db.members].sort((a, b) =>
    compareMembersByPartAndTenure(a, b, periodsByMember)
  );
  for (const m of sortedMembers) {
    memSheet.addRow({
      loginId: m.login_id,
      name: m.name,
      part: m.part,
      role: m.role,
      admin: m.is_admin ? "○" : "",
      join: m.join_date,
      leave: m.leave_date ?? "",
      status: m.status === "active" ? "在籍" : "退団",
    });
  }

  // 5. 操作履歴シート
  const logSheet = workbook.addWorksheet("操作履歴");
  logSheet.columns = [
    { header: "日時", key: "at", width: 22 },
    { header: "操作者", key: "actor", width: 14 },
    { header: "操作", key: "action", width: 22 },
    { header: "対象", key: "target", width: 18 },
    { header: "本人承認", key: "self", width: 10 },
    { header: "変更後", key: "after", width: 45 },
  ];
  logSheet.getRow(1).eachCell((c) => Object.assign(c, { style: headerStyle }));
  for (const log of db.audit_logs.slice(0, 1000)) {
    logSheet.addRow({
      at: log.created_at,
      actor: log.actor_name,
      action: log.action,
      target: `${log.target_type}:${log.target_id ?? ""}`,
      self: log.is_self_approval ? "本人承認" : "",
      after: log.after_data ? JSON.stringify(log.after_data) : "",
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
