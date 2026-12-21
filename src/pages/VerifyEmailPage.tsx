import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { Brand } from '@/components/Brand';
import { Button } from '@/components/ui/Button';
import { getErrorMessage } from '@/lib/utils';

export default function VerifyEmailPage() {
  const { token } = useParams();
  const [state, setState] = useState<'checking' | 'success' | 'error'>('checking');
  const [message, setMessage] = useState('Verifying your new email address…');

  useEffect(() => {
    if (!token) {
      setState('error');
      setMessage('This verification link is invalid.');
      return;
    }
    let cancelled = false;
    api
      .confirmEmailChange({ token })
      .then((result) => {
        if (cancelled) return;
        setState('success');
        setMessage(result.message);
      })
      .catch((error) => {
        if (cancelled) return;
        setState('error');
        setMessage(getErrorMessage(error, 'This verification link is invalid or has expired.'));
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <header className="border-b border-ink/8 bg-white">
        <div className="mx-auto flex h-[68px] max-w-5xl items-center px-5">
          <Brand />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-5 py-16">
        <div className="w-full max-w-md rounded-3xl border border-ink/8 bg-white p-8 text-center shadow-card">
          {state === 'checking' ? (
            <>
              <Loader2 className="mx-auto h-10 w-10 animate-spin text-brand-500" />
              <h1 className="mt-4 text-[20px] font-bold text-ink">Verifying your email</h1>
              <p className="mt-2 text-[13.5px] text-ink-400">{message}</p>
            </>
          ) : state === 'success' ? (
            <>
              <CheckCircle2 className="mx-auto h-12 w-12 text-leaf-600" />
              <h1 className="mt-4 text-[22px] font-bold text-ink">Email verified</h1>
              <p className="mt-2 text-[13.5px] leading-relaxed text-ink-400">{message}</p>
              <div className="mt-6 flex justify-center gap-2">
                <Button onClick={() => (window.location.href = '/portal/profile')}>Back to my profile</Button>
              </div>
            </>
          ) : (
            <>
              <XCircle className="mx-auto h-12 w-12 text-red-500" />
              <h1 className="mt-4 text-[22px] font-bold text-ink">Verification failed</h1>
              <p className="mt-2 text-[13.5px] leading-relaxed text-ink-400">{message}</p>
              <div className="mt-6">
                <Link to="/portal/profile" className="text-sm font-bold text-brand-700 hover:underline">
                  Request a new email change from your profile
                </Link>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
