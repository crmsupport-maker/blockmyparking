import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { Brand } from '@/components/Brand';

const POINTS = [
  'Live colour-coded parking layout for your block',
  'Hold a bay atomically while you complete the request',
  'Download your PDF allotment letter once approved',
  'Every action tracked with role-based permissions',
];

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  wide = false,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="grid min-h-screen bg-paper lg:grid-cols-[0.92fr_1.08fr]">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-ink text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          <div className="grid-paper absolute inset-0 opacity-[0.14]" />
          <div className="absolute -right-24 -top-24 h-[420px] w-[420px] rounded-full bg-brand-600/35 blur-3xl" />
          <div className="absolute -bottom-32 -left-20 h-[360px] w-[360px] rounded-full bg-leaf-500/15 blur-3xl" />
        </div>
        <div className="relative">
          <Brand light to="/" />
        </div>

        <div className="relative max-w-md">
          <div className="mb-8 grid w-fit grid-cols-4 gap-1.5" aria-hidden>
            {['bg-leaf-500', 'bg-sun-500', 'bg-sky-ink-500', 'bg-brand-500', 'bg-leaf-500', 'bg-brand-500', 'bg-slate-500', 'bg-leaf-500'].map(
              (tone, index) => (
                <span key={index} className={`h-11 w-11 rounded-xl border border-white/10 ${tone} opacity-90`} />
              ),
            )}
          </div>
          <h2 className="font-display text-[34px] font-extrabold leading-[1.12] tracking-tight text-white">
            Your parking space.
            <br />
            Chosen by you, allotted for real.
          </h2>
          <ul className="mt-8 space-y-3.5">
            {POINTS.map((point) => (
              <li key={point} className="flex items-start gap-3 text-[14px] leading-snug text-white/75">
                <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0 text-leaf-400" aria-hidden />
                {point}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative flex items-center gap-2 text-[12px] text-white/45">
          <ShieldCheck className="h-4 w-4 text-leaf-400" aria-hidden />
          Role-based access · Server-validated writes · Firebase protected
        </div>
      </aside>

      {/* Form panel */}
      <main className="flex min-h-screen flex-col">
        <header className="flex items-center justify-between px-5 py-5 sm:px-8 lg:hidden">
          <Brand />
          <Link to="/" className="text-[13px] font-semibold text-ink-500 hover:text-ink">
            Back to home
          </Link>
        </header>
        <div className="flex flex-1 items-start justify-center px-5 pb-12 pt-4 sm:px-8 lg:items-center lg:py-12">
          <div className={wide ? 'w-full max-w-[640px] animate-fade-up' : 'w-full max-w-[440px] animate-fade-up'}>
            <div className="mb-7">
              <Link to="/" className="mb-5 hidden text-[13px] font-semibold text-ink-400 transition hover:text-ink lg:inline-flex">
                ← Back to homepage
              </Link>
              <h1 className="font-display text-[28px] font-extrabold leading-tight tracking-tight text-ink sm:text-[32px]">
                {title}
              </h1>
              {subtitle ? <p className="mt-2 text-sm leading-relaxed text-ink-400">{subtitle}</p> : null}
            </div>
            <div className="rounded-3xl border border-ink/8 bg-white p-6 shadow-card sm:p-8">{children}</div>
            {footer ? <div className="mt-6 text-center text-sm text-ink-400">{footer}</div> : null}
          </div>
        </div>
      </main>
    </div>
  );
}
