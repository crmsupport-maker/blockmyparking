import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Loader2, ShieldX, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';
import { formatDateTime, getErrorMessage } from '@/lib/utils';
import type { AllotmentVerification } from '@/types';

/**
 * Public allotment-letter verification page (/verify/:verificationId).
 *
 * Works without login. The QR id is looked up server-side by the
 * rate-limited `verifyAllotmentLetter` callable; nothing encoded in the QR is
 * trusted and no personal details are shown. Read-only by design.
 */

const RESULT: Record<
  AllotmentVerification['status'],
  { title: string; description: string; tone: 'valid' | 'warning' | 'invalid'; icon: typeof CheckCircle2 }
> = {
  valid: {
    title: 'Genuine and valid',
    description: 'This allotment letter was issued by Block My Parking and is currently valid.',
    tone: 'valid',
    icon: CheckCircle2,
  },
  superseded: {
    title: 'Genuine but superseded',
    description: 'This letter is genuine, but a newer version has been issued. Use the latest letter from the resident portal.',
    tone: 'warning',
    icon: AlertTriangle,
  },
  revoked: {
    title: 'Genuine but revoked',
    description: 'This letter is genuine, but the allocation it records has been revoked. It is no longer valid.',
    tone: 'warning',
    icon: AlertTriangle,
  },
  expired: {
    title: 'Genuine but expired',
    description: 'This letter is genuine, but it has expired and is no longer valid.',
    tone: 'warning',
    icon: AlertTriangle,
  },
  invalid: {
    title: 'Not found',
    description: 'No allotment letter matches this verification link. Check the QR code or contact the society office.',
    tone: 'invalid',
    icon: XCircle,
  },
};

const TONE: Record<'valid' | 'warning' | 'invalid', string> = {
  valid: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  warning: 'border-amber-400 bg-amber-50 text-amber-800',
  invalid: 'border-red-300 bg-red-50 text-red-800',
};

export default function VerifyDocumentPage() {
  const { verificationId = '' } = useParams();
  const [result, setResult] = useState<AllotmentVerification | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setResult(null);
    if (!verificationId) {
      setResult({ status: 'invalid', verifiedAt: Date.now() });
      setLoading(false);
      return undefined;
    }
    api
      .verifyAllotmentLetter({ verificationId })
      .then((value) => {
        if (!cancelled) setResult(value);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, 'Verification is temporarily unavailable. Please try again.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [verificationId]);

  const meta = result ? RESULT[result.status] : null;
  const Icon = meta?.icon ?? ShieldX;

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F8FA]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-5 sm:px-8">
          <Link to="/" className="inline-flex items-center gap-2.5" aria-label="Ratna Corp.">
            <span className="inline-flex h-8 w-8 items-center justify-center overflow-hidden rounded-md bg-white ring-1 ring-slate-200">
              <img src="/ratna-logo.png" alt="" className="h-full w-full scale-125 object-contain" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-[#0F1B2D]">Ratna Corp.</span>
          </Link>
          <span className="text-xs font-medium text-slate-500">Document verification</span>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-5 py-16">
        <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 sm:p-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Allotment letter check</p>
          <h1 className="mt-1.5 font-display text-xl font-semibold tracking-tight text-slate-900">Verify a parking allotment letter</h1>

          {loading ? (
            <div className="mt-8 flex items-center gap-3 text-sm text-slate-500" role="status">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Checking BMP’s records…
            </div>
          ) : error ? (
            <div className="mt-6 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
              {error}
            </div>
          ) : result && meta ? (
            <div className="mt-6 space-y-4">
              <div className={`flex items-start gap-3 rounded-md border px-4 py-3 ${TONE[meta.tone]}`} role="status">
                <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                <div>
                  <p className="font-semibold">{meta.title}</p>
                  <p className="mt-0.5 text-[13px] leading-relaxed opacity-90">{meta.description}</p>
                </div>
              </div>
              {result.status !== 'invalid' ? (
                <dl className="divide-y divide-slate-100 rounded-md border border-slate-200 text-sm">
                  {result.docRef ? (
                    <div className="flex justify-between gap-4 px-4 py-2.5">
                      <dt className="text-slate-500">Document reference</dt>
                      <dd className="truncate font-mono text-[12.5px] font-semibold text-slate-900 tabular-nums">{result.docRef}</dd>
                    </div>
                  ) : null}
                  {result.projectName ? (
                    <div className="flex justify-between gap-4 px-4 py-2.5">
                      <dt className="text-slate-500">Project</dt>
                      <dd className="text-right font-medium text-slate-900">{result.projectName}</dd>
                    </div>
                  ) : null}
                  {result.parkingNumber ? (
                    <div className="flex justify-between gap-4 px-4 py-2.5">
                      <dt className="text-slate-500">Parking number</dt>
                      <dd className="font-mono font-semibold text-slate-900 tabular-nums">{result.parkingNumber}</dd>
                    </div>
                  ) : null}
                  {result.issuedAt ? (
                    <div className="flex justify-between gap-4 px-4 py-2.5">
                      <dt className="text-slate-500">Issued</dt>
                      <dd className="text-right font-medium text-slate-900">{formatDateTime(result.issuedAt)}</dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
              <p className="text-[11.5px] leading-relaxed text-slate-500">
                Checked {formatDateTime(result.verifiedAt)} · Only the authenticity of the document is shown here; no
                resident details are published.
              </p>
            </div>
          ) : null}

          <div className="mt-8 flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => window.location.assign('/')}>
              Go to Block My Parking
            </Button>
            <Button variant="ghost" onClick={() => window.location.reload()}>
              Check again
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
