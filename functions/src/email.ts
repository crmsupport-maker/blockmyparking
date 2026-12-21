import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { REGION, type EmailProvider } from './config';
import { db, Timestamp } from './firebase';
import { getNotificationSettings } from './settings';
import type { NotificationDoc } from './types';

interface SendResult {
  ok: boolean;
  provider: string;
  id?: string;
  error?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function resolveProvider(configured: EmailProvider): EmailProvider {
  const envProvider = process.env.EMAIL_PROVIDER as EmailProvider | undefined;
  // The admin-facing setting wins when it is an explicit provider; the env var
  // remains a fallback when the setting is left on the safe "console" default
  // and the deployment sets EMAIL_PROVIDER=resend/sendgrid.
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
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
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
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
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

/**
 * Delivers a notification email using the configured provider.
 * API keys come exclusively from the Functions environment — never from
 * Firestore or client input.
 */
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
  const fromEmail = settings.emailFrom || process.env.EMAIL_FROM || 'notifications@blockmyparking.com';
  const fromName = settings.emailFromName || process.env.EMAIL_FROM_NAME || 'BMP — Block My Parking';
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

  // console provider — structured log so delivery is visible in Cloud Logging / emulator logs.
  logger.info('[email:console] outbound email', {
    from,
    to: message.to,
    subject: message.subject,
    preview: message.text.slice(0, 280),
  });
  return { ok: true, provider: 'console', id: `console-${Date.now()}` };
}

/**
 * Firestore trigger: delivers the queued email attached to a notification and
 * records delivery status. Failures never throw, so the trigger does not
 * retry-loop; the in-app notification is always preserved.
 */
export const onNotificationCreated = onDocumentCreated(
  { document: 'notifications/{notificationId}', region: REGION, retry: false },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;
    const data = snapshot.data() as NotificationDoc;
    const email = data.email;
    if (!email || email.status !== 'pending') return;

    let result: SendResult;
    try {
      result = await deliverEmail({
        to: email.to,
        subject: email.subject,
        html: email.html,
        text: email.text,
      });
    } catch (error) {
      result = {
        ok: false,
        provider: 'unknown',
        error: error instanceof Error ? error.message : 'Unexpected email delivery error',
      };
    }

    const update = {
      'email.status': result.ok ? 'sent' : 'failed',
      'email.provider': result.provider,
      'email.sentAt': result.ok ? Timestamp.now() : null,
      'email.error': result.ok ? null : (result.error ?? 'Delivery failed').slice(0, 500),
    };
    await snapshot.ref.update(update).catch((err) => {
      logger.error('[email] failed to record delivery status', err);
    });
    if (!result.ok) {
      logger.warn('[email] delivery failed', { notificationId: event.params.notificationId, error: result.error });
    }
  },
);
