import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, Mail } from 'lucide-react';
import { AuthLayout } from '@/components/AuthLayout';
import { Button } from '@/components/ui/Button';
import { Alert, Field } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { auth, USE_EMULATORS } from '@/lib/firebase';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '@/lib/constants';
import { authErrorMessage, isEmail } from '@/lib/validation';

interface LocationState {
  from?: string;
}

export default function LoginPage() {
  const { status, homePath, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as LocationState | null)?.from;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState<string | null>(null);

  // Once AuthContext resolves the signed-in profile, route by role.
  useEffect(() => {
    if (status === 'signed_in') {
      navigate(from && from !== '/login' ? from : homePath, { replace: true });
    } else if (status === 'incomplete' && !submitting) {
      navigate('/register?complete=1', { replace: true });
    }
  }, [status, homePath, from, navigate, submitting]);

  const submit = async (nextEmail: string, nextPassword: string) => {
    setErrors({});
    try {
      await signInWithEmailAndPassword(auth, nextEmail.trim(), nextPassword);
    } catch (error) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/user-disabled') {
        await signOut().catch(() => undefined);
      }
      setErrors({ form: authErrorMessage(code) });
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    if (!isEmail(email)) nextErrors.email = 'Enter a valid email address.';
    if (!password) nextErrors.password = 'Enter your password.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setSubmitting(true);
    await submit(email, password);
    setSubmitting(false);
  };

  const handleDemo = async (demoEmail: string) => {
    setEmail(demoEmail);
    setPassword(DEMO_PASSWORD);
    setDemoLoading(demoEmail);
    await submit(demoEmail, DEMO_PASSWORD);
    setDemoLoading(null);
  };

  const busy = submitting || demoLoading !== null;

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to explore parking availability, track your requests and download your allotment letter."
      footer={
        <>
          New to BMP?{' '}
          <Link to="/register" className="font-semibold text-brand-700 underline-offset-4 hover:underline">
            Create your resident profile
          </Link>
        </>
      }
    >
      {errors.form ? (
        <Alert tone="error" className="mb-5">
          {errors.form}
        </Alert>
      ) : null}

      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
        <Field label="Email address" htmlFor="login-email" error={errors.email} required>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="field-input pl-10"
              disabled={busy}
            />
          </div>
        </Field>

        <Field label="Password" htmlFor="login-password" error={errors.password} required>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your password"
              className="field-input pl-10 pr-11"
              disabled={busy}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-ink-400 transition hover:bg-paper hover:text-ink"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              tabIndex={-1}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </Field>

        <div className="flex items-center justify-end">
          <Link to="/forgot-password" className="text-[13px] font-semibold text-brand-700 underline-offset-4 hover:underline">
            Forgot password?
          </Link>
        </div>

        <Button type="submit" size="lg" loading={submitting && demoLoading === null} disabled={busy} className="w-full" rightIcon={<ArrowRight className="h-4 w-4" />}>
          Sign in
        </Button>
      </form>

      {USE_EMULATORS ? (
        <div className="mt-7 border-t border-dashed border-ink/12 pt-6">
          <div className="mb-3 flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-sun-600" aria-hidden />
            <p className="text-[12.5px] font-bold uppercase tracking-[0.12em] text-ink-400">Local emulator demo accounts</p>
          </div>
          <p className="mb-3 text-xs leading-relaxed text-ink-400">
            These seeded accounts exist only in the local Firebase Emulator Suite. Password for all:{' '}
            <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-[11px] text-ink-600">{DEMO_PASSWORD}</code>
          </p>
          <div className="grid grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.filter((account) => account.role !== 'developer').map((account) => (
              <button
                key={account.email}
                type="button"
                disabled={busy}
                onClick={() => void handleDemo(account.email)}
                className="rounded-xl border border-ink/10 bg-paper/50 px-3 py-2.5 text-left transition hover:border-ink/25 hover:bg-paper disabled:opacity-50"
              >
                <span className="block text-[12.5px] font-bold text-ink">
                  {account.name}
                  {demoLoading === account.email ? ' · signing in…' : ''}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-ink-400">{account.email}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </AuthLayout>
  );
}
