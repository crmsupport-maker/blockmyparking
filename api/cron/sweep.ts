import type { VercelRequest, VercelResponse } from '@vercel/node';
import { timingSafeEqual } from 'node:crypto';
import { applyExpressShims, resolveModuleExports } from '../_backend';
import * as triggersModule from '../../functions/src/triggers';
import * as emailQueueModule from '../../functions/src/emailQueue';

type SweepRunner = { runSweep?: () => Promise<Record<string, unknown>> };
type EmailQueue = { processPendingEmails?: (limit: number) => Promise<{ sent: number; failed: number }> };

const runSweep = resolveModuleExports<SweepRunner>(triggersModule).runSweep;
const processPendingEmails = resolveModuleExports<EmailQueue>(emailQueueModule).processPendingEmails;

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Daily maintenance endpoint (Vercel Cron on Hobby is limited to once/day).
 * Releases expired holds, expires unreviewed requests, retries missing letters
 * and drains queued emails. Admins can also run the sweep on demand from the UI.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applyExpressShims(req, res);

  const secret = process.env.CRON_SECRET;
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Use GET.' });
    return;
  }
  if (!secret) {
    // Never expose a maintenance endpoint just because the secret is missing.
    res.status(503).json({ error: 'CRON_SECRET is not configured.' });
    return;
  }
  if (!safeEqual(req.headers.authorization ?? '', `Bearer ${secret}`)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    if (!runSweep) throw new Error('Sweep runner is unavailable.');
    const sweep = await runSweep();
    const email = processPendingEmails ? await processPendingEmails(20).catch(() => ({ sent: 0, failed: 0 })) : { sent: 0, failed: 0 };
    res.status(200).json({ ok: true, sweep, email });
  } catch (error) {
    res.status(500).json({ ok: false, error: error instanceof Error ? error.message : 'Sweep failed' });
  }
}
