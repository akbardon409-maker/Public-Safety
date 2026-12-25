import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { getDb, type StoredAlert } from './store.ts';

export interface NotificationConfigStatus {
  emailConfigured: boolean;
  emailProvider: 'smtp' | 'resend' | 'none';
  smsConfigured: boolean;
  smsProvider: 'twilio' | 'none';
}

export interface DeliveryResult {
  status: 'sent' | 'failed' | 'not_configured';
  provider: string;
  errorMessage?: string;
}

export function getNotificationConfigStatus(): NotificationConfigStatus {
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasTwilio = Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_FROM_NUMBER?.trim()
  );

  return {
    emailConfigured: hasSmtp || hasResend,
    emailProvider: hasSmtp ? 'smtp' : hasResend ? 'resend' : 'none',
    smsConfigured: hasTwilio,
    smsProvider: hasTwilio ? 'twilio' : 'none',
  };
}

function logDelivery(
  channel: 'email' | 'sms',
  recipient: string,
  subject: string,
  bodyPreview: string,
  result: DeliveryResult
) {
  try {
    const db = getDb();
    const id = `ntf-${Date.now()}-${crypto.randomInt(100, 999)}`;
    db.prepare(
      `INSERT INTO notification_logs
       (id, channel, recipient, subject, body_preview, status, provider, error_message, created_at, sort_ts)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      channel,
      recipient,
      subject.slice(0, 160),
      bodyPreview.slice(0, 300),
      result.status,
      result.provider,
      result.errorMessage ? result.errorMessage.slice(0, 300) : null,
      new Date().toLocaleString(),
      Date.now()
    );
  } catch {
    // Do not break caller flow on log write issues
  }
}

export async function sendEmailNotification(
  to: string,
  subject: string,
  text: string
): Promise<DeliveryResult> {
  const cfg = getNotificationConfigStatus();
  const from =
    process.env.SMTP_FROM?.trim() ||
    process.env.SMTP_USER?.trim() ||
    'noreply@civicshield.local';

  let result: DeliveryResult;

  if (cfg.emailProvider === 'smtp') {
    try {
      const port = Number(process.env.SMTP_PORT || 587);
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST!.trim(),
        port,
        secure: port === 465,
        auth: {
          user: process.env.SMTP_USER!.trim(),
          pass: process.env.SMTP_PASS!.trim(),
        },
      });
      await transporter.sendMail({ from, to, subject, text });
      result = { status: 'sent', provider: 'smtp' };
    } catch (err) {
      result = {
        status: 'failed',
        provider: 'smtp',
        errorMessage: err instanceof Error ? err.message : 'SMTP delivery failed.',
      };
    }
  } else if (cfg.emailProvider === 'resend') {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to: [to], subject, text }),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        result = {
          status: 'failed',
          provider: 'resend',
          errorMessage: `Resend HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 120)}` : ''}`,
        };
      } else {
        result = { status: 'sent', provider: 'resend' };
      }
    } catch (err) {
      result = {
        status: 'failed',
        provider: 'resend',
        errorMessage: err instanceof Error ? err.message : 'Resend delivery failed.',
      };
    }
  } else {
    result = {
      status: 'not_configured',
      provider: 'none',
      errorMessage: 'Configure SMTP_* or RESEND_API_KEY env vars to send real emails.',
    };
  }

  logDelivery('email', to, subject, text, result);
  return result;
}

export async function sendSmsNotification(
  to: string,
  body: string
): Promise<DeliveryResult> {
  const cfg = getNotificationConfigStatus();
  let result: DeliveryResult;

  if (cfg.smsProvider === 'twilio') {
    try {
      const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
      const token = process.env.TWILIO_AUTH_TOKEN!.trim();
      const from = process.env.TWILIO_FROM_NUMBER!.trim();
      const auth = Buffer.from(`${sid}:${token}`).toString('base64');
      const form = new URLSearchParams({ From: from, To: to, Body: body.slice(0, 480) });
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
        }
      );
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        result = {
          status: 'failed',
          provider: 'twilio',
          errorMessage: `Twilio HTTP ${res.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`,
        };
      } else {
        result = { status: 'sent', provider: 'twilio' };
      }
    } catch (err) {
      result = {
        status: 'failed',
        provider: 'twilio',
        errorMessage: err instanceof Error ? err.message : 'Twilio SMS delivery failed.',
      };
    }
  } else {
    result = {
      status: 'not_configured',
      provider: 'none',
      errorMessage: 'Configure TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN & TWILIO_FROM_NUMBER env vars.',
    };
  }

  logDelivery('sms', to, 'CivicShield SMS Alert', body, result);
  return result;
}

export async function dispatchAlertNotifications(alert: StoredAlert): Promise<void> {
  const db = getDb();
  const rows = db
    .prepare('SELECT email, phone, district, categories_json FROM subscriptions')
    .all() as { email: string; phone: string; district: string; categories_json: string }[];

  const subject = `[${alert.severity}] ${alert.title} (${alert.district})`;
  const message = `${alert.title}\nSeverity: ${alert.severity} · District: ${alert.district}\n${alert.summary}\nGuidance: ${alert.guidance.join(' | ')}`;

  for (const row of rows) {
    let cats: string[] = [];
    try {
      cats = JSON.parse(row.categories_json ?? '[]');
    } catch {
      cats = [];
    }
    const matchesDistrict =
      row.district === 'All Districts' ||
      alert.district === 'All Districts' ||
      row.district.toLowerCase() === alert.district.toLowerCase();
    const matchesCategory = cats.length === 0 || cats.includes(alert.category);
    if (!matchesDistrict || !matchesCategory) continue;

    if (row.email) {
      await sendEmailNotification(row.email, subject, message);
    }
    if (row.phone) {
      await sendSmsNotification(row.phone, `${subject}: ${alert.summary}`);
    }
  }
}
