import { Resend } from "resend";
import { REQUEST_TYPE_LABELS } from "./constants";
import { formatYen } from "./domain/fiscal";
import type { AccountingRequest, Member, SystemSettings } from "./types";

export interface NotificationResult {
  sent: boolean;
  recipients: string[];
  mode: "resend" | "console" | "skipped";
  error?: string;
}

export async function notifyApproversOfNewRequest(params: {
  request: AccountingRequest;
  applicant: Pick<Member, "name" | "part">;
  approvers: Pick<Member, "name" | "role" | "notification_email" | "status">[];
  settings: SystemSettings["email_notifications"];
}): Promise<NotificationResult> {
  if (!params.settings.enabled) {
    return { sent: false, recipients: [], mode: "skipped" };
  }

  const recipients = params.approvers
    .filter(
      (m) =>
        m.status === "active" &&
        (m.role === "会計" || m.role === "会計補佐") &&
        Boolean(m.notification_email && m.notification_email.includes("@"))
    )
    .map((m) => m.notification_email!.trim());

  if (recipients.length === 0) {
    return { sent: false, recipients: [], mode: "skipped" };
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const typeLabel = REQUEST_TYPE_LABELS[params.request.request_type];
  const subject = `【Amour会計】新規申請: ${typeLabel}（${params.applicant.name} / ${formatYen(params.request.amount)}）`;
  const text = [
    "Amour Wind Orchestra 会計システムより新しい申請が届きました。",
    "",
    `申請種別: ${typeLabel}`,
    `申請者: ${params.applicant.name}（${params.applicant.part}）`,
    `発生日: ${params.request.occurred_date}`,
    `金額: ${formatYen(params.request.amount)}`,
    params.request.target_months.length > 0 ? `対象月: ${params.request.target_months.join(", ")}` : null,
    params.request.description ? `内容: ${params.request.description}` : null,
    "",
    `承認画面: ${appUrl}/approvals`,
    "",
    "※会計・会計補佐の全員へ通知しています。どなたか1名が承認してください。",
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.info("[Email Notification - Dev/Local Mode]", { recipients, subject, text });
    return { sent: true, recipients, mode: "console" };
  }

  try {
    const resend = new Resend(apiKey);
    const from = params.settings.from || process.env.MAIL_FROM || "onboarding@resend.dev";
    await resend.emails.send({
      from,
      to: recipients,
      subject,
      text,
    });
    return { sent: true, recipients, mode: "resend" };
  } catch (err) {
    const message = err instanceof Error ? err.message : "メール送信に失敗しました";
    console.error("[Email Notification Error]", message);
    return { sent: false, recipients, mode: "resend", error: message };
  }
}

export async function sendTestEmail(to: string, fromAddress: string): Promise<NotificationResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.info("[Test Email - Dev/Local Mode]", { to, from: fromAddress });
    return { sent: true, recipients: [to], mode: "console" };
  }
  try {
    const resend = new Resend(apiKey);
    await resend.emails.send({
      from: fromAddress || process.env.MAIL_FROM || "onboarding@resend.dev",
      to: [to],
      subject: "【Amour会計】通知メール テスト送信",
      text: "Amour Wind Orchestra 会計Webシステムからのテスト通知メールです。正常に受信できています。",
    });
    return { sent: true, recipients: [to], mode: "resend" };
  } catch (err) {
    return {
      sent: false,
      recipients: [to],
      mode: "resend",
      error: err instanceof Error ? err.message : "送信に失敗しました",
    };
  }
}
