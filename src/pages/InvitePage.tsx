import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { ArrowRight, CarFront, CheckCircle2, KeyRound, Loader2, Lock, Mail } from 'lucide-react';
import { auth } from '@/lib/firebase';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Alert, Badge } from '@/components/ui/primitives';
import { Brand, RatnaCorpLockup } from '@/components/Brand';
import { useI18n } from '@/context/LanguageContext';
import { getErrorMessage } from '@/lib/utils';
import { passwordIssues } from '@/lib/validation';
import type { InvitationPreview } from '@/types';

const REASON_TEXT: Record<string, string> = {
  not_found: 'This invitation link has already been used or has expired. Please contact the BMP administration team if you need assistance.',
  expired: 'This invitation link has expired. Please contact the BMP administration team for a new invitation.',
  revoked: 'This invitation was revoked by the society office. Please contact them if you need assistance.',
  used: 'This invitation link has already been used. Please sign in to your account instead.',
};

function tokenFromInput(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    const parts = url.pathname.split('/').filter(Boolean);
    const index = parts.indexOf('invite');
    return index >= 0 ? (parts[index + 1] ?? '') : trimmed;
  } catch {
    return trimmed;
  }
}

export default function InvitePage() {
  const { token: routeToken } = useParams();
  const { locale } = useI18n();
  const navigate = useNavigate();
  const [manual, setManual] = useState('');
  const [token, setToken] = useState(routeToken ?? '');
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [loading, setLoading] = useState(Boolean(routeToken));
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [activating, setActivating] = useState(false);
  const [activatedEmail, setActivatedEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!routeToken) return;
    setToken(routeToken);
  }, [routeToken]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getCustomerInvitationByToken({ token })
      .then((result) => {
        if (!cancelled) setPreview(result);
      })
      .catch((err) => {
        if (!cancelled) {
          setPreview(null);
          setError(getErrorMessage(err, 'Could not verify this invitation link.'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const passwordProblems = useMemo(() => passwordIssues(password, locale), [password, locale]);
  const canActivate =
    preview?.valid === true && password.length > 0 && passwordProblems.length === 0 && password === confirm && !activating;

  const activate = async () => {
    setActivating(true);
    setError(null);
    try {
      const result = await api.activateCustomerInvitation({ token, password });
      setActivatedEmail(result.email);
      try {
        await signInWithEmailAndPassword(auth, result.email, password);
        navigate('/portal', { replace: true });
      } catch {
        setError('Your account is active, but automatic sign-in failed. Please sign in with your email and password.');
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Could not activate your invitation.'));
    } finally {
      setActivating(false);
    }
  };

  return (
    <div className="min-h-screen bg-paper">
      <header className="border-b border-ink/8 bg-white">
        <div className="mx-auto flex h-[68px] max-w-5xl items-center justify-between px-5">
          <Brand />
          <Button variant="ghost" size="sm" onClick={() => navigate('/login')}>
            Customer login
          </Button>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-8 px-5 py-12 lg:grid-cols-[1fr_1fr] lg:items-start">
        <div>
          <Badge className="border-brand-200 bg-brand-50 text-brand-800">Invitation</Badge>
          <h1 className="mt-4 font-display text-[34px] font-extrabold leading-tight tracking-tight text-ink sm:text-[42px]">
            Activate your BMP account.
          </h1>
          <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-ink-500">
            Your society has invited you to the Block My Parking allocation portal. Open the secure link from your
            invitation email, set a password, and your project, block, flat and BHK details will be ready for you.
          </p>
          <div className="mt-5">
            <RatnaCorpLockup />
          </div>

          {!routeToken ? (
            <div className="mt-7 rounded-lg border border-ink/8 bg-white p-5">
              <label htmlFor="invite-token" className="field-label">
                Paste your invitation link or token
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="invite-token"
                  className="field-input flex-1"
                  value={manual}
                  onChange={(event) => setManual(event.target.value)}
                  placeholder="https://…/invite/…"
                />
                <Button
                  leftIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={() => {
                    const next = tokenFromInput(manual);
                    if (next) {
                      setToken(next);
                      navigate(`/invite/${next}`);
                    }
                  }}
                >
                  Continue
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="rounded-lg border border-ink/8 bg-white p-6 shadow-card sm:p-7">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-ink-400">
              <Loader2 className="h-6 w-6 animate-spin" />
              <p className="mt-3 text-sm">Verifying your invitation…</p>
            </div>
          ) : error && !preview ? (
            <Alert tone="error" title="Invitation not available">
              {error}
            </Alert>
          ) : preview && !preview.valid ? (
            <div className="py-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-red-50 text-red-600">
                <Lock className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-center text-[18px] font-bold text-ink">This invitation can’t be used</h2>
              <p className="mt-2 text-center text-[13.5px] leading-relaxed text-ink-400">
                {REASON_TEXT[preview.reason ?? 'not_found']}
              </p>
              <div className="mt-5 flex justify-center">
                <Button variant="outline" onClick={() => navigate('/login')}>
                  Go to sign in
                </Button>
              </div>
            </div>
          ) : preview?.valid ? (
            <div>
              <div className="flex items-center gap-2 text-brand-700">
                <CarFront className="h-4.5 w-4.5" />
                <p className="text-[12px] font-bold uppercase tracking-[0.14em]">Your parking allocation portal</p>
              </div>
              <h2 className="mt-2 text-[22px] font-bold text-ink">Welcome, {preview.customerName}!</h2>
              <dl className="mt-4 grid gap-x-4 gap-y-2 rounded-lg border border-ink/8 bg-paper/60 p-4 text-[12.5px] sm:grid-cols-2">
                {[
                  ['Customer ID', preview.customerCode],
                  ['Project', preview.projectName],
                  ['Block', preview.blockName],
                  ['Flat', preview.flatNumber],
                  ['Apartment', preview.bhkType ?? 'Not set'],
                  ['Max entitlement', preview.maxEntitlement !== undefined ? String(preview.maxEntitlement) : '—'],
                  ['Eligible basement', (preview.basementNames ?? []).join(', ') || 'All'],
                ].map(([label, value]) => (
                  <div key={label as string}>
                    <dt className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">{label}</dt>
                    <dd className="font-semibold text-ink-700">{value as string}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-[11.5px] text-ink-400">
                These details are set by your society office and cannot be changed here.
              </p>

              {activatedEmail ? (
                <div className="mt-5">
                  <Alert tone="success" title="Account activated">
                    {activatedEmail} is ready. {error ?? 'You can now sign in to your portal.'}
                  </Alert>
                  <div className="mt-4 flex gap-2">
                    <Button onClick={() => navigate('/login')}>Sign in</Button>
                  </div>
                </div>
              ) : (
                <form
                  className="mt-5 space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (canActivate) void activate();
                  }}
                >
                  <div>
                    <label htmlFor="invite-password" className="field-label">
                      Choose a password
                    </label>
                    <input
                      id="invite-password"
                      type="password"
                      className="field-input"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="new-password"
                    />
                  </div>
                  <div>
                    <label htmlFor="invite-confirm" className="field-label">
                      Confirm password
                    </label>
                    <input
                      id="invite-confirm"
                      type="password"
                      className="field-input"
                      value={confirm}
                      onChange={(event) => setConfirm(event.target.value)}
                      autoComplete="new-password"
                    />
                  </div>
                  {password ? (
                    <ul className="space-y-0.5 text-[11.5px]">
                      {[
                        ['At least 8 characters', password.length >= 8],
                        ['A letter', /[A-Za-z]/.test(password)],
                        ['A number', /[0-9]/.test(password)],
                        ['Both passwords match', password === confirm && confirm.length > 0],
                      ].map(([label, ok]) => (
                        <li key={label as string} className={ok ? 'text-leaf-700' : 'text-ink-400'}>
                          {ok ? <CheckCircle2 className="mr-1 inline h-3 w-3" /> : <KeyRound className="mr-1 inline h-3 w-3" />}
                          {label}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {error ? (
                    <Alert tone="error" title="Could not activate">
                      {error}
                    </Alert>
                  ) : null}
                  <Button type="submit" className="w-full" loading={activating} disabled={!canActivate}>
                    Activate my account
                  </Button>
                  <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-ink-400">
                    <Mail className="h-3 w-3" /> Use the email your society invited.
                  </p>
                </form>
              )}
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
