import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyExpressShims, NON_CALLABLE_EXPORTS, resolveModuleExports } from './_backend';
import * as callablesModule from '../functions/src/index';
import * as emailQueueModule from '../functions/src/emailQueue';

type CallableHandler = (req: VercelRequest, res: VercelResponse) => Promise<void>;
type EmailQueue = { processPendingEmails?: (limit: number) => Promise<{ sent: number; failed: number }> };

const callables = resolveModuleExports<Record<string, CallableHandler>>(callablesModule);
const emailQueue = resolveModuleExports<EmailQueue>(emailQueueModule);
const processPendingEmails = emailQueue.processPendingEmails;

/**
 * Free-mode callable dispatcher (SPARK plan + Vercel):
 * POST /api/callables   { "name": "approveBooking", "data": { ... } }
 *
 * Speaks the same JSON envelope as Firebase callables ({ data } in,
 * { result } out) so the frontend uses one transport everywhere.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applyExpressShims(req, res);

  if (req.method !== 'POST') {
    res.status(405).json({ error: { status: 'INVALID_ARGUMENT', message: 'Use POST.' } });
    return;
  }

  const body = (req.body ?? {}) as { name?: string; data?: unknown };
  const name = typeof body.name === 'string' ? body.name : '';
  const callable = name ? callables[name] : undefined;
  if (!name || !callable || NON_CALLABLE_EXPORTS.has(name)) {
    res.status(404).json({ error: { status: 'NOT_FOUND', message: 'Unknown callable.' } });
    return;
  }

  // The firebase-functions onCall wrapper reads the Firebase envelope.
  req.body = { data: body.data ?? {} };
  await callable(req, res);

  // No Firestore triggers on Vercel: drain queued notification emails inline.
  if (res.statusCode < 400 && processPendingEmails) {
    await processPendingEmails(5).catch(() => undefined);
  }
}
