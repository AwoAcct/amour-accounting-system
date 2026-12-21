/**
 * ローカルDB (.data/amour-db.json) の全データを Supabase 本番プロジェクトへ移行するスクリプト
 *
 * 使い方:
 *   1. .env.local に NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を設定
 *   2. 任意で INITIAL_MIGRATION_PASSWORD を設定（未設定時はメンバーごとに安全なランダムパスワードを生成し .data/migrated-passwords.csv に出力）
 *   3. node scripts/migrate-local-to-supabase.mjs
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvFile(path.join(process.cwd(), ".env.local"));
loadEnvFile(path.join(process.cwd(), ".env"));

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const INTERNAL_DOMAIN = process.env.AUTH_INTERNAL_DOMAIN || "amour.local";
const FIXED_PASSWORD = process.env.INITIAL_MIGRATION_PASSWORD || "";

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("エラー: .env.local に NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を設定してください。");
  process.exit(1);
}

const DB_PATH = path.join(process.cwd(), ".data", "amour-db.json");
if (!fs.existsSync(DB_PATH)) {
  console.error(`エラー: ${DB_PATH} が見つかりません。`);
  process.exit(1);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toDeterministicUuid(val) {
  if (!val) return null;
  if (UUID_RE.test(val)) return val;
  const hash = crypto.createHash("sha256").update(`amour-id:${val}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const ALL = UPPER + LOWER + DIGITS;

function genPassword(len = 12) {
  const chars = [
    UPPER[crypto.randomInt(0, UPPER.length)],
    LOWER[crypto.randomInt(0, LOWER.length)],
    DIGITS[crypto.randomInt(0, DIGITS.length)],
  ];
  while (chars.length < len) chars.push(ALL[crypto.randomInt(0, ALL.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const db = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
  console.log(
    `ローカルDB読み込み完了: 団員 ${db.members.length}名 / 期間 ${db.member_periods.length}件 / 申請 ${db.requests.length}件 / 取引 ${db.transactions.length}件 / 納入記録 ${db.dues_payments.length}件`
  );

  // 1. 年度（まず closed_by は null で登録し、団員登録後に必要なら更新）
  if (db.fiscal_years?.length) {
    const fyRows = db.fiscal_years.map((fy) => ({
      ...fy,
      closed_by: null,
    }));
    const { error } = await supabase.from("fiscal_years").upsert(fyRows, { onConflict: "year" });
    if (error) throw new Error(`fiscal_years: ${error.message}`);
  }

  // 2. 会計区分・料金設定・カテゴリ・繰越金・予算・権限設定
  if (db.funds?.length) {
    const fundRows = db.funds.map((f) => ({ ...f, id: toDeterministicUuid(f.id) }));
    const { error } = await supabase.from("funds").upsert(fundRows, { onConflict: "id" });
    if (error) throw new Error(`funds: ${error.message}`);
  }
  if (db.fee_plans?.length) {
    const { error } = await supabase.from("fee_plans").upsert(db.fee_plans, { onConflict: "fiscal_year" });
    if (error) throw new Error(`fee_plans: ${error.message}`);
  }
  if (db.categories?.length) {
    const catRows = db.categories.map((c) => ({
      ...c,
      id: toDeterministicUuid(c.id),
      fund_id: toDeterministicUuid(c.fund_id),
      parent_id: toDeterministicUuid(c.parent_id),
    }));
    const parents = catRows.filter((c) => !c.parent_id);
    const children = catRows.filter((c) => c.parent_id);
    if (parents.length) {
      const { error } = await supabase.from("categories").upsert(parents, { onConflict: "id" });
      if (error) throw new Error(`categories(parent): ${error.message}`);
    }
    if (children.length) {
      const { error } = await supabase.from("categories").upsert(children, { onConflict: "id" });
      if (error) throw new Error(`categories(child): ${error.message}`);
    }
  }
  if (db.fund_carryovers?.length) {
    const coRows = db.fund_carryovers.map((co) => ({
      ...co,
      fund_id: toDeterministicUuid(co.fund_id),
    }));
    const { error } = await supabase
      .from("fund_carryovers")
      .upsert(coRows, { onConflict: "fiscal_year,fund_id" });
    if (error) throw new Error(`fund_carryovers: ${error.message}`);
  }
  if (db.budgets?.length) {
    const budgetRows = db.budgets.map((b) => ({
      id: toDeterministicUuid(b.id),
      fiscal_year: b.fiscal_year,
      category_id: toDeterministicUuid(b.category_id),
      amount: b.amount,
      updated_at: b.updated_at,
    }));
    const { error } = await supabase
      .from("budgets")
      .upsert(budgetRows, { onConflict: "fiscal_year,category_id" });
    if (error) throw new Error(`budgets: ${error.message}`);
  }
  if (db.role_permissions?.length) {
    const sanitizedPerms = db.role_permissions.map((rp) => ({
      role: rp.role,
      operation: rp.operation,
      allowed: rp.allowed,
      updated_at: rp.updated_at,
    }));
    const { error } = await supabase
      .from("role_permissions")
      .upsert(sanitizedPerms, { onConflict: "role,operation" });
    if (error) throw new Error(`role_permissions: ${error.message}`);
  }

  // 3. 団員（Supabase Auth ユーザー作成 ＋ public.members 投入）
  const { data: existingAuthUsers, error: listAuthErr } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  if (listAuthErr) throw new Error(`listUsers: ${listAuthErr.message}`);
  const authByEmail = new Map(
    (existingAuthUsers?.users ?? []).map((u) => [u.email?.toLowerCase(), u.id])
  );

  const passwordRecords = [];

  for (const m of db.members) {
    const memberUuid = toDeterministicUuid(m.id);
    const email = `${m.login_id.toLowerCase()}@${INTERNAL_DOMAIN}`;
    let authUserId = authByEmail.get(email);
    let issuedPassword = "(既存ユーザーのため変更なし)";

    if (!authUserId) {
      const pw = FIXED_PASSWORD || genPassword(12);
      const { data: created, error: authErr } = await supabase.auth.admin.createUser({
        email,
        password: pw,
        email_confirm: true,
      });
      if (authErr || !created.user) {
        throw new Error(`Auth作成失敗 (${m.login_id}): ${authErr?.message}`);
      }
      authUserId = created.user.id;
      issuedPassword = pw;
    }

    const row = {
      id: memberUuid,
      auth_user_id: authUserId,
      login_id: m.login_id,
      name: m.name,
      part: m.part,
      role: m.role,
      is_admin: Boolean(m.is_admin),
      dues_exempt: Boolean(m.dues_exempt),
      entrance_fee_exempt: Boolean(m.entrance_fee_exempt),
      exempt_months: m.exempt_months ?? [],
      join_date: m.join_date,
      leave_date: m.leave_date ?? null,
      status: m.status,
      notification_email: m.notification_email ?? null,
      must_change_password: true,
      totp_enabled: false,
      created_at: m.created_at,
      updated_at: m.updated_at,
    };

    const { error: memErr } = await supabase.from("members").upsert(row, { onConflict: "id" });
    if (memErr) throw new Error(`members (${m.login_id}): ${memErr.message}`);

    passwordRecords.push({
      login_id: m.login_id,
      name: m.name,
      part: m.part,
      role: m.role,
      initial_password: issuedPassword,
    });
  }

  // 4. 在籍期間
  if (db.member_periods?.length) {
    const periodRows = db.member_periods.map((p) => ({
      ...p,
      id: toDeterministicUuid(p.id),
      member_id: toDeterministicUuid(p.member_id),
    }));
    const { error } = await supabase.from("member_periods").upsert(periodRows, { onConflict: "id" });
    if (error) throw new Error(`member_periods: ${error.message}`);
  }

  // 5. 申請・取引・団費納入記録・報告書備考
  if (db.requests?.length) {
    const reqRows = db.requests.map((r) => ({
      ...r,
      id: toDeterministicUuid(r.id),
      applicant_id: toDeterministicUuid(r.applicant_id),
      approver_id: toDeterministicUuid(r.approver_id),
      category_id: toDeterministicUuid(r.category_id),
      fund_id: toDeterministicUuid(r.fund_id),
    }));
    const { error } = await supabase.from("requests").upsert(reqRows, { onConflict: "id" });
    if (error) throw new Error(`requests: ${error.message}`);
  }
  if (db.transactions?.length) {
    const txRows = db.transactions.map((t) => ({
      ...t,
      id: toDeterministicUuid(t.id),
      category_id: toDeterministicUuid(t.category_id),
      fund_id: toDeterministicUuid(t.fund_id),
      member_id: toDeterministicUuid(t.member_id),
      request_id: toDeterministicUuid(t.request_id),
      created_by: toDeterministicUuid(t.created_by),
      cancelled_by: toDeterministicUuid(t.cancelled_by),
    }));
    const { error } = await supabase.from("transactions").upsert(txRows, { onConflict: "id" });
    if (error) throw new Error(`transactions: ${error.message}`);
  }
  if (db.dues_payments?.length) {
    const dpRows = db.dues_payments.map((dp) => ({
      ...dp,
      id: toDeterministicUuid(dp.id),
      member_id: toDeterministicUuid(dp.member_id),
      transaction_id: toDeterministicUuid(dp.transaction_id),
    }));
    const { error } = await supabase.from("dues_payments").upsert(dpRows, { onConflict: "id" });
    if (error) throw new Error(`dues_payments: ${error.message}`);
  }
  if (db.report_notes?.length) {
    const rnRows = db.report_notes.map((rn) => ({
      ...rn,
      id: toDeterministicUuid(rn.id),
      fund_id: toDeterministicUuid(rn.fund_id),
      category_id: toDeterministicUuid(rn.category_id),
      updated_by: toDeterministicUuid(rn.updated_by),
    }));
    const { error } = await supabase
      .from("report_notes")
      .upsert(rnRows, { onConflict: "fiscal_year,fund_id,category_id" });
    if (error) throw new Error(`report_notes: ${error.message}`);
  }

  // 6. システム設定
  if (db.system_settings) {
    const entries = Object.entries(db.system_settings).map(([key, value]) => ({ key, value }));
    const { error } = await supabase.from("system_settings").upsert(entries, { onConflict: "key" });
    if (error) throw new Error(`system_settings: ${error.message}`);
  }

  // 7. 初期パスワード一覧をローカル専用ディレクトリ (.data/) に書き出し
  const csvPath = path.join(process.cwd(), ".data", "migrated-passwords.csv");
  const csvLines = [
    "\uFEFFログインID,氏名,パート,役職,初期パスワード",
    ...passwordRecords.map(
      (r) => `"${r.login_id}","${r.name}","${r.part}","${r.role}","${r.initial_password}"`
    ),
  ];
  fs.writeFileSync(csvPath, csvLines.join("\n"), "utf8");

  console.log("\n=== Supabase 本番プロジェクトへの移行が完了しました ===");
  console.log(`移行した団員数: ${passwordRecords.length}名`);
  console.log(`移行した在籍期間: ${db.member_periods.length}件`);
  console.log(`移行した申請: ${db.requests.length}件 / 取引: ${db.transactions.length}件 / 納入記録: ${db.dues_payments.length}件`);
  console.log(`初期パスワード一覧: ${csvPath}（※Gitには含まれません。安全な場所に保管し不要になったら削除してください）`);
}

main().catch((err) => {
  console.error("移行エラー:", err);
  process.exit(1);
});
