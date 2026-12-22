import { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { CircleHelp, GraduationCap, Play, RotateCcw, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useOnboarding } from '@/components/features/onboarding/OnboardingContext';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/controls';
import { Button } from '@/components/ui/Button';
import { resolveHelp, tourStepForRole } from '@/lib/helpContent';
import { cn } from '@/lib/utils';

/**
 * Persistent header Help (?) button. Opens a contextual panel for the
 * current route (resolved via the route→help registry), with a deep-link
 * into the relevant section of the existing guided tour — or the Getting
 * Started guide when the page has no dedicated tour section. Opening or
 * using Help never resets an in-progress tour.
 */
export function ContextualHelp() {
  const { role, hasPerm } = useAuth();
  const location = useLocation();
  const onboarding = useOnboarding();
  const [open, setOpen] = useState(false);

  const resolved = useMemo(
    () => (role ? resolveHelp(location.pathname, role, (permission) => hasPerm(permission)) : null),
    // hasPerm identity changes frequently; route+role are the meaningful keys.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [location.pathname, role],
  );

  if (!role || !resolved) return null;
  const { entry, isFallback } = resolved;
  const tourActive = onboarding.tourActive;
  const tourStepId = tourStepForRole(entry, role);

  const openTourSection = () => {
    setOpen(false);
    if (tourStepId) onboarding.startTourAtStep(tourStepId);
    else onboarding.openGuide();
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-tour="help-button"
          aria-label="Help for this page"
          title="Help for this page"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-ink/10 bg-white text-ink-600 transition hover:border-brand-300 hover:text-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          <CircleHelp className="h-5 w-5" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={10}
        aria-label={`Help: ${entry.title}`}
        className="max-h-[80dvh] w-[min(92vw,380px)] overflow-y-auto p-0"
      >
        <div className="p-4 sm:p-5">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-brand-700">
            Help · {isFallback ? 'Your workspace' : entry.title}
          </p>
          <h3 className="mt-1 font-display text-[17px] font-bold leading-snug text-ink">{entry.title}</h3>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-500">{entry.summary}</p>

          {entry.actions.length > 0 ? (
            <>
              <h4 className="mt-4 text-[11px] font-bold uppercase tracking-[0.12em] text-ink-300">On this page you can</h4>
              <ul className="mt-1.5 space-y-1.5">
                {entry.actions.map((action) => (
                  <li key={action} className="flex gap-2 text-[12.5px] leading-relaxed text-ink-600">
                    <span aria-hidden className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />
                    <span>{action}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {entry.restrictions ? (
            <div className="mt-4 flex gap-2 rounded-xl border border-sun-200 bg-sun-50 px-3 py-2.5 text-[12px] leading-relaxed text-sun-800" role="note">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{entry.restrictions}</span>
            </div>
          ) : null}

          {isFallback ? (
            <p className="mt-3 text-[11.5px] text-ink-400">
              There’s no page-specific help for this exact view yet — here’s the closest overview for your workspace.
            </p>
          ) : null}

          <div className="mt-4 space-y-1.5 border-t border-ink/8 pt-3.5">
            <Button
              size="sm"
              className="w-full"
              disabled={tourActive}
              leftIcon={tourStepId ? <Play className="h-3.5 w-3.5" /> : <GraduationCap className="h-3.5 w-3.5" />}
              onClick={openTourSection}
            >
              {tourStepId ? 'Take the guided tour for this page' : 'Open the Getting Started guide'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className={cn('w-full text-ink-500')}
              disabled={tourActive}
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => {
                setOpen(false);
                onboarding.restartTour();
              }}
            >
              Restart Guided Tour
            </Button>
            {tourActive ? (
              <p className="text-center text-[11px] leading-relaxed text-ink-400">
                A guided tour is already in progress — closing Help won’t reset it.
              </p>
            ) : (
              <p className="text-center text-[11px] text-ink-300">Press Esc or tap outside to close</p>
            )}
          </div>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
