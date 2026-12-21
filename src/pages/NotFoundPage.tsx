import { Compass, Home } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';

/** Route-level 404. Also usable inside the authenticated AppShell content area. */
export default function NotFoundPage() {
  const navigate = useNavigate();
  const { status, homePath } = useAuth();
  const signedIn = status === 'signed_in';

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center px-4 py-14 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-ink text-white shadow-ink">
        <Compass className="h-6 w-6" aria-hidden />
      </div>
      <p className="mt-5 font-mono text-[12px] font-bold uppercase tracking-[0.18em] text-brand-600">Error 404</p>
      <h1 className="mt-1.5 font-display text-[28px] font-bold tracking-tight text-ink">This page isn’t parked here</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-400">
        The page you’re looking for doesn’t exist, may have moved, or you may not have access to it from your workspace.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <Button variant="primary" leftIcon={<Home className="h-4 w-4" />} onClick={() => navigate(signedIn ? homePath : '/')}>
          {signedIn ? 'Back to my dashboard' : 'Back to home'}
        </Button>
      </div>
    </div>
  );
}
