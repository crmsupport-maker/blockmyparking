import { createHash, randomBytes } from 'node:crypto';
import { REGION } from './config';
import { auth, db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { getActor } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { consumeRateLimit } from './rateLimit';
import { sendMail, appBaseUrl, SMTP_PASS_SECRET } from './mail';
import { emailChangeNoticeEmail, emailChangeVerificationEmail } from './emailTemplates';
import { asRecord, normalizeEmail, requireString } from './validate';
import { badRequest, failedPrecondition, notFound } from './errors';
import type { UserDoc } from './types';

/**
 * Communication email preferences.
 *
 * `users/{uid}.email` is the login/recovery email. `preferredEmail` is the
 * verified booking-communication address. A change is only applied after the
 * new address verifies a single-use token; the old address is notified.
 */

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function formatExpiry(ms: number): string {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(ms));
}

export const requestEmailChange = defineCallable<
  { newEmail: string },
  { message: string; emailSent: boolean; warning: string | null }
>({ region: REGION, timeoutSeconds: 60, secrets: [SMTP_PASS_SECRET] }, async (request) => {
  const actor = await getActor(request);
  const payload = asRecord(request.data);
  const newEmail = normalizeEmail(payload.newEmail, 'New email address');
  await consumeRateLimit(actor.uid, 'requestEmailChange', 5, 3600);

  const currentPreferred = actor.profile.preferredEmail ?? actor.profile.email;
  if (newEmail === actor.profile.email || newEmail === currentPreferred) {
    throw badRequest('That email address is already in use on this account.');
  }
  const existing = await auth.getUserByEmail(newEmail).catch(() => null);
  if (existing) throw badRequest('That email address already belongs to another account.');

  const token = randomBytes(32).toString('base64url');
  const expiresAt = Timestamp.fromMillis(Date.now() + TOKEN_TTL_MS);
  const now = Timestamp.now();
  const userRef = db.collection('users').doc(actor.uid);
  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(
    userRef,
    {
      emailChange: {
        pendingEmail: newEmail,
        tokenHash: hashToken(token),
        expiresAt,
        requestedAt: now,
      },
      updatedAt: now,
      updatedBy: actor.uid,
    },
    { merge: true },
  );
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: 'profile.email_change_requested',
      entityType: 'user',
      entityId: actor.uid,
      summary: `Requested communication email change to ${newEmail}`,
      metadata: { from: currentPreferred, to: newEmail },
    }),
  );
  await batch.commit();

  const verifyUrl = `${appBaseUrl()}/verify-email/${token}`;
  const expiresOn = formatExpiry(expiresAt.toMillis());
  const [verifyMail, noticeMail] = await Promise.all([
    sendMail({
      to: newEmail,
      ...emailChangeVerificationEmail({
        customerName: actor.profile.fullName,
        newEmail,
        verifyUrl,
        expiresOn,
      }),
    }),
    sendMail({
      to: actor.profile.email,
      ...emailChangeNoticeEmail({ customerName: actor.profile.fullName, newEmail }),
    }),
  ]);

  const failed = !verifyMail.ok;
  return {
    message: failed
      ? 'Change requested, but the verification email could not be sent. Please try again later.'
      : `Verification link sent to ${newEmail}. Your current email stays active until it is verified.`,
    emailSent: verifyMail.ok,
    warning: failed ? (verifyMail.error ?? 'Email delivery failed.') : noticeMail.ok ? null : 'The notice to your old address failed, but the verification email was sent.',
  };
});

export const cancelEmailChange = defineCallable<Record<string, unknown> | undefined, { message: string }>(
  { region: REGION },
  async (request) => {
    const actor = await getActor(request);
    await db.collection('users').doc(actor.uid).set({ emailChange: null, updatedAt: Timestamp.now() }, { merge: true });
    return { message: 'Pending email change cancelled.' };
  },
);

export const confirmEmailChange = defineCallable<{ token: string }, { message: string }>(
  { region: REGION, timeoutSeconds: 60 },
  async (request) => {
    const payload = asRecord(request.data);
    const token = requireString(payload.token, 'Verification token', { min: 20, max: 200 });
    const ip = request.rawRequest?.ip || 'unknown';
    await consumeRateLimit(`emailchange_${createHash('sha256').update(ip).digest('hex').slice(0, 24)}`, 'confirmEmailChange', 20, 600);

    const snap = await db.collection('users').where('emailChange.tokenHash', '==', hashToken(token)).limit(1).get();
    if (snap.empty) throw notFound('This verification link is invalid or has already been used.');
    const userRef = snap.docs[0].ref;
    const now = Timestamp.now();

    const applied = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(userRef);
      if (!fresh.exists) return null;
      const user = fresh.data() as UserDoc;
      const change = user.emailChange;
      if (!change || change.tokenHash !== hashToken(token)) return null;
      if (change.expiresAt.toMillis() <= now.toMillis()) {
        throw failedPrecondition('This verification link has expired. Request a new email change from your profile.');
      }
      tx.set(
        userRef,
        {
          preferredEmail: change.pendingEmail,
          emailChange: null,
          updatedAt: now,
        },
        { merge: true },
      );
      tx.set(
        newAuditRef(),
        buildAuditEntry({
          actor: { uid: user.uid, name: user.fullName, role: user.role },
          action: 'profile.email_changed',
          entityType: 'user',
          entityId: user.uid,
          summary: `Communication email changed to ${change.pendingEmail}`,
          metadata: { from: user.preferredEmail ?? user.email, to: change.pendingEmail },
        }),
      );
      return change.pendingEmail;
    });

    if (!applied) throw notFound('This verification link is invalid or has already been used.');
    return { message: `${applied} is now your verified communication email.` };
  },
);
