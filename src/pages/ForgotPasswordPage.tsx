import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { sendPasswordResetEmail } from 'firebase/auth';
import { ArrowLeft, Mail, MailCheck } from 'lucide-react';
import { AuthLayout } from '@/components/AuthLayout';
import { Button } from '@/components/ui/Button';
import { Alert, Field } from '@/components/ui/primitives';
import { useI18n } from '@/context/LanguageContext';
import { auth } from '@/lib/firebase';
import { authErrorMessage, isEmail } from '@/lib/validation';

export default function ForgotPasswordPage() {
  const { locale } = useI18n();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!isEmail(email)) {
      setError('Enter the email address you registered with.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setSentTo(email.trim());
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      // Do not reveal whether an account exists for unknown-user errors.
      if (code === 'auth/user-not-found') {
        setSentTo(email.trim());
      } else {
        setError(authErrorMessage(code, locale));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter your account email and we’ll send you a secure link to choose a new password."
      footer={
        <Link to="/login" className="inline-flex items-center gap-1.5 font-semibold text-brand-700 underline-offset-4 hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back to sign in
        </Link>
      }
    >
      {sentTo ? (
        <div className="space-y-5">
          <Alert tone="success" title="Check your inbox">
            If an account exists for <span className="font-semibold">{sentTo}</span>, a password reset email is on its way. The
            link expires shortly for your security.
          </Alert>
          <div className="flex items-start gap-3 rounded-md bg-paper p-4 text-[13px] leading-relaxed text-ink-500">
            <MailCheck className="mt-0.5 h-4.5 w-4.5 shrink-0 text-leaf-600" aria-hidden />
            <p>
              Didn’t receive it? Check spam or promotions, wait a minute, then try again. Staff accounts created by an
              administrator must use the email address on file.
            </p>
          </div>
          <Button variant="outline" className="w-full" onClick={() => setSentTo(null)}>
            Use a different email
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
          {error ? (
            <Alert tone="error" className="mb-1">
              {error}
            </Alert>
          ) : null}
          <Field label="Email address" htmlFor="reset-email" error={error ?? undefined} required>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
              <input
                id="reset-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="field-input pl-10"
                disabled={submitting}
              />
            </div>
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={submitting}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
