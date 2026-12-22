import type { Query } from 'firebase-admin/firestore';
import { REGION } from './config';
import { db } from './firebase';
import { defineCallable } from './https';
import { requirePermission } from './guards';
import { fileStorageMode, storageProviderForMode } from './blobStore';
import { isGeminiConfigured, geminiModel } from './gemini';
import { isR2Configured } from './r2Storage';

/**
 * Developer-only operational health snapshot.
 * Aggregates counts (cheap Firestore count queries) and recent failures -
 * never credentials, tokens or resident document contents.
 */

async function count(collection: string, filters: [string, FirebaseFirestore.WhereFilterOp, unknown][] = []): Promise<number> {
  let query: Query = db.collection(collection);
  for (const [field, op, value] of filters) query = query.where(field, op, value);
  const snap = await query.count().get();
  return snap.data().count;
}

function safeGeminiModel(): string | null {
  if (!isGeminiConfigured()) return null;
  try {
    return geminiModel();
  } catch {
    return 'not-configured';
  }
}

export interface SystemHealth {
  generatedAt: number;
  environment: {
    backend: string;
    region: string;
    storageMode: string;
    storageProvider: string;
    smtpConfigured: boolean;
    geminiConfigured: boolean;
    geminiModel: string | null;
    r2Configured: boolean;
    emailProviderSetting: string | null;
  };
  counts: Record<string, number>;
  emails: { pending: number; sending: number; failed: number; recentFailures: { id: string; subject: string; error: string; attempts: number; at: number | null }[] };
  imports: { total: number; failed: number; recentFailures: { id: string; fileName: string; format: string; at: number | null }[] };
  maintenance: { lastSweepAt: number | null; lastSweepSummary: string | null };
}

export const getSystemHealth = defineCallable<Record<string, unknown> | undefined, SystemHealth>(
  { region: REGION },
  async (request) => {
    // `security.read` is a Developer-only permission in the default matrix.
    await requirePermission(request, 'security.read');

    const [
      users,
      activeUsers,
      disabledUsers,
      viewers,
      staff,
      projects,
      blocks,
      basements,
      slots,
      bookings,
      pendingBookings,
      allocatedBookings,
      rejectedBookings,
      cancelledBookings,
      expiredBookings,
      documents,
      invitations,
      imports,
      failedImports,
      emailPending,
      emailSending,
      emailFailed,
    ] = await Promise.all([
      count('users'),
      count('users', [['status', '==', 'active']]),
      count('users', [['status', '==', 'disabled']]),
      count('users', [['role', '==', 'viewer']]),
      count('users', [['role', 'in', ['editor', 'admin', 'developer']]]),
      count('projects'),
      count('blocks'),
      count('basements'),
      count('parkingSlots'),
      count('bookings'),
      count('bookings', [['status', 'in', ['submitted', 'pending_review']]]),
      count('bookings', [['status', 'in', ['approved', 'allocated', 'occupied']]]),
      count('bookings', [['status', '==', 'rejected']]),
      count('bookings', [['status', '==', 'cancelled']]),
      count('bookings', [['status', '==', 'expired']]),
      count('documents'),
      count('customerInvitations'),
      count('layoutImports'),
      count('layoutImports', [['status', '==', 'failed']]),
      count('notifications', [['email.status', '==', 'pending']]),
      count('notifications', [['email.status', '==', 'sending']]),
      count('notifications', [['email.status', '==', 'failed']]),
    ]);

    const [failedEmailDocs, failedImportDocs, recentAudit, notificationSettings] = await Promise.all([
      db.collection('notifications').where('email.status', '==', 'failed').limit(10).get(),
      db.collection('layoutImports').where('status', '==', 'failed').limit(5).get(),
      db.collection('auditLogs').orderBy('createdAt', 'desc').limit(60).get(),
      db.collection('systemSettings').doc('notifications').get(),
    ]);

    const sweep = recentAudit.docs.find((doc) => doc.data().action === 'maintenance.expiry_sweep');

    return {
      generatedAt: Date.now(),
      environment: {
        backend: process.env.VERCEL ? 'vercel-serverless' : 'firebase-functions',
        region: REGION,
        storageMode: fileStorageMode(),
        storageProvider: storageProviderForMode(),
        smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
        geminiConfigured: isGeminiConfigured(),
        geminiModel: safeGeminiModel(),
        r2Configured: isR2Configured(),
        emailProviderSetting: (notificationSettings.data()?.emailProvider as string | undefined) ?? null,
      },
      counts: {
        users,
        activeUsers,
        disabledUsers,
        viewers,
        staff,
        projects,
        blocks,
        basements,
        slots,
        bookings,
        pendingBookings,
        allocatedBookings,
        rejectedBookings,
        cancelledBookings,
        expiredBookings,
        documents,
        invitations,
        imports,
      },
      emails: {
        pending: emailPending,
        sending: emailSending,
        failed: emailFailed,
        recentFailures: failedEmailDocs.docs.map((doc) => {
          const email = (doc.data().email ?? {}) as {
            subject?: string;
            error?: string;
            attempts?: number;
            lastAttemptAt?: { toMillis?: () => number };
          };
          return {
            id: doc.id,
            subject: String(email.subject ?? '(no subject)').slice(0, 120),
            error: String(email.error ?? 'Delivery failed').slice(0, 200),
            attempts: Number(email.attempts ?? 0),
            at: email.lastAttemptAt?.toMillis?.() ?? null,
          };
        }),
      },
      imports: {
        total: imports,
        failed: failedImports,
        recentFailures: failedImportDocs.docs.map((doc) => {
          const data = doc.data();
          return {
            id: doc.id,
            fileName: String(data.fileName ?? ''),
            format: String(data.format ?? ''),
            at: data.createdAt?.toMillis?.() ?? null,
          };
        }),
      },
      maintenance: {
        lastSweepAt: sweep?.data().createdAt?.toMillis?.() ?? null,
        lastSweepSummary: sweep ? String(sweep.data().summary ?? '') : null,
      },
    };
  },
);
