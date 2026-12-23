import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyExpressShims, NON_CALLABLE_EXPORTS, resolveModuleExports } from './_backend';
import * as callablesModule from '../functions/src/index';
import * as emailQueueModule from '../functions/src/emailQueue';
import * as pushQueueModule from '../functions/src/pushQueue';

type CallableHandler = (req: VercelRequest, res: VercelResponse) => Promise<void>;
type EmailQueue = { processPendingEmails?: (limit: number) => Promise<{ sent: number; failed: number }> };
type PushQueue = { processPendingPushes?: (limit: number) => Promise<{ sent: number; skipped: number; failed: number }> };

interface EndpointShape {
  callableTrigger?: unknown;
  eventTrigger?: unknown;
}

/**
 * Only genuine callable endpoints may be dispatched. This is derived from the
 * firebase-functions endpoint metadata, not from a hand-maintained name list,
 * so a newly exported helper or trigger can never become publicly invokable.
 */
function isCallableHandler(handler: unknown): handler is CallableHandler {
  return (
    typeof handler === 'function' &&
    Boolean((handler as { __endpoint?: EndpointShape }).__endpoint?.callableTrigger) &&
    !(handler as { __endpoint?: EndpointShape }).__endpoint?.eventTrigger
  );
}

const callables = resolveModuleExports<Record<string, unknown>>(callablesModule);
const emailQueue = resolveModuleExports<EmailQueue>(emailQueueModule);
const pushQueue = resolveModuleExports<PushQueue>(pushQueueModule);
const processPendingEmails = emailQueue.processPendingEmails;
const processPendingPushes = pushQueue.processPendingPushes;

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
  if (!name || !callable || !isCallableHandler(callable) || NON_CALLABLE_EXPORTS.has(name)) {
    res.status(404).json({ error: { status: 'NOT_FOUND', message: 'Unknown callable.' } });
    return;
  }

  // The firebase-functions onCall wrapper reads the Firebase envelope.
  req.body = { data: body.data ?? {} };
  await callable(req, res);

  // No Firestore triggers on Vercel: drain queued notification emails and
  // device notifications inline.
  if (res.statusCode < 400) {
    if (processPendingEmails) await processPendingEmails(5).catch(() => undefined);
    if (processPendingPushes) await processPendingPushes(3).catch(() => undefined);
  }
}
