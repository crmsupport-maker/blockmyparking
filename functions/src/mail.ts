import nodemailer from 'nodemailer';
import { logger } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import type { EmailProvider } from './config';
import { getNotificationSettings } from './settings';

/**
 * SMTP password. Declared as a Firebase Functions secret so it is injected at
 * runtime (Secret Manager) and never stored in the repository. In the emulator
 * it is read from functions/.env.local.
 */
export const SMTP_PASS_SECRET = defineSecret('SMTP_PASS');

/**
 * Central mail service.
 *
 * Delivery preference:
 *   1. SMTP (Nodemailer) when SMTP_HOST is configured - used for invitations,
 *      verification and transactional mail.
 *   2. The notification provider (`console` | `resend` | `sendgrid`) configured
 *      in systemSettings/notifications, as a fallback.
 *
 * SMTP credentials live only in the Functions environment / Secret Manager.
 */

export interface SendResult {
  ok: boolean;
  provider: string;
  id?: string;
  error?: string;
}

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  from?: string;
  fromName?: string;
  replyTo?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function defaultFrom(): { email: string; name: string } {
  return {
    email:
      process.env.SMTP_FROM_EMAIL ||
      process.env.EMAIL_FROM ||
      'notifications@blockmyparking.com',
    name:
      process.env.SMTP_FROM_NAME ||
      process.env.EMAIL_FROM_NAME ||
      'BMP - Block My Parking',
  };
}

export function appBaseUrl(): string {
  const url = process.env.APP_BASE_URL || process.env.PUBLIC_APP_URL || process.env.VITE_APP_URL;
  if (!url) {
    throw new Error('APP_BASE_URL must be configured to build links inside emails.');
  }
  return url.replace(/\/+$/, '');
}

function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

async function sendWithSmtp(message: MailMessage): Promise<SendResult> {
  const host = process.env.SMTP_HOST as string;
  const port = Number(process.env.SMTP_PORT || 587);
  const secure =
    String(process.env.SMTP_SECURE ?? '').toLowerCase() === 'true' || port === 465;
  const user = process.env.SMTP_USER as string;
  const pass = process.env.SMTP_PASS as string;
  const from = message.from ?? defaultFrom().email;
  const fromName = message.fromName ?? defaultFrom().name;

  const transport = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 20_000,
  });

  try {
    const info = await transport.sendMail({
      from: `${fromName} <${from}>`,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(message.replyTo ? { replyTo: message.replyTo } : {}),
    });
    return { ok: true, provider: 'smtp', id: info.messageId };
  } finally {
    transport.close();
  }
}

function resolveProvider(configured: EmailProvider): EmailProvider {
  const envProvider = process.env.EMAIL_PROVIDER as EmailProvider | undefined;
  if (configured === 'console' && (envProvider === 'resend' || envProvider === 'sendgrid')) {
    return envProvider;
  }
  return configured;
}

async function sendWithResend(params: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendResult> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${params.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: params.from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
      text: params.text,
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    return { ok: false, provider: 'resend', error: `Resend API responded ${res.status}: ${detail}` };
  }
  const data = (await res.json().catch(() => ({}))) as { id?: string };
  return { ok: true, provider: 'resend', id: data.id };
}

async function sendWithSendgrid(params: {
  apiKey: string;
  from: string;
  fromName: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendResult> {
  const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${params.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: params.to }], subject: params.subject }],
      from: { email: params.from, name: params.fromName },
      content: [
        { type: 'text/plain', value: params.text },
        { type: 'text/html', value: params.html },
      ],
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    return { ok: false, provider: 'sendgrid', error: `SendGrid API responded ${res.status}: ${detail}` };
  }
  return { ok: true, provider: 'sendgrid', id: res.headers.get('x-message-id') ?? undefined };
}

/** Delivers through the configured notification provider (non-SMTP). */
export async function deliverEmail(message: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendResult> {
  if (!EMAIL_REGEX.test(message.to)) {
    return { ok: false, provider: 'none', error: 'Recipient email address is invalid.' };
  }
  const settings = await getNotificationSettings();
  const provider = resolveProvider(settings.emailProvider);
  const fromEmail = settings.emailFrom || defaultFrom().email;
  const fromName = settings.emailFromName || defaultFrom().name;
  const from = `${fromName} <${fromEmail}>`;

  if (provider === 'resend') {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return { ok: false, provider: 'resend', error: 'RESEND_API_KEY is not configured on Cloud Functions.' };
    try {
      return await sendWithResend({ apiKey, from, ...message });
    } catch (error) {
      return { ok: false, provider: 'resend', error: error instanceof Error ? error.message : 'Network error' };
    }
  }

  if (provider === 'sendgrid') {
    const apiKey = process.env.SENDGRID_API_KEY;
    if (!apiKey) return { ok: false, provider: 'sendgrid', error: 'SENDGRID_API_KEY is not configured on Cloud Functions.' };
    try {
      return await sendWithSendgrid({ apiKey, from, fromName, ...message });
    } catch (error) {
      return { ok: false, provider: 'sendgrid', error: error instanceof Error ? error.message : 'Network error' };
    }
  }

  logger.info('[email:console] outbound email', {
    from,
    to: message.to,
    subject: message.subject,
    preview: message.text.slice(0, 280),
  });
  return { ok: true, provider: 'console', id: `console-${Date.now()}` };
}

/**
 * Sends a transactional email, preferring SMTP when configured and retrying a
 * transient SMTP failure once. Never throws: failures are returned so callers
 * can record delivery status without losing the business action.
 */
export async function sendMail(message: MailMessage): Promise<SendResult> {
  if (!EMAIL_REGEX.test(message.to)) {
    return { ok: false, provider: 'none', error: 'Recipient email address is invalid.' };
  }
  if (smtpConfigured()) {
    let lastError = 'SMTP delivery failed';
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        return await sendWithSmtp(message);
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'SMTP delivery failed';
        logger.warn('[mail] SMTP attempt failed', { attempt, to: message.to, error: lastError });
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 800));
      }
    }
    // Fall through to the provider fallback only when it is explicitly set.
    if (!process.env.EMAIL_PROVIDER || process.env.EMAIL_PROVIDER === 'console') {
      return { ok: false, provider: 'smtp', error: lastError };
    }
  }
  return deliverEmail(message);
}
